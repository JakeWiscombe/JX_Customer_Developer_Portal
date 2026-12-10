import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import express from 'express';
import session from 'express-session';
import { MongoClient, ObjectId } from 'mongodb';

// Load API credentials, database connection, and service URLs from the Express app's .env file.
dotenv.config({
	path: fileURLToPath(new URL('./.env', import.meta.url))
});

const app = express();

if (process.env.NODE_ENV === 'production') {
	app.set('trust proxy', 1);
}

let appReady = false;
let startupFailed = false;

// Listen immediately for Hostinger, but do not serve routes until startup finishes.
app.use((req, res, next) => {
	if (!appReady) {
		res.setHeader('Retry-After', '5');
		res.setHeader('Cache-Control', 'no-store');
		return res.status(503).send(
			startupFailed
				? 'JX Portal is temporarily unavailable.'
				: 'JX Portal is starting up. Please refresh shortly.'
		);
	}

	next();
});
const port = Number(process.env.PORT || 3000);
const directory = path.dirname(fileURLToPath(import.meta.url));
const svelteOrigin = process.env.SVELTE_REDIRECT_URI || `http://localhost:${port}`;
const defaultAppOrigin =
	process.env.NODE_ENV === 'production' ? svelteOrigin : `http://localhost:${port}`;
const appOrigin = new URL(process.env.ORIGIN || defaultAppOrigin).origin;
// adapter-node otherwise assumes HTTPS when it cannot infer a forwarded protocol.
process.env.ORIGIN = appOrigin;
const secureSessionCookie = appOrigin.startsWith('https://');
const mongoUri = process.env.MONGODB_URI;
const orderCurrency = 'GBP';

// Fail during startup instead of accepting requests that cannot be persisted.
if (!mongoUri) {
	throw new Error('Missing MONGODB_URI environment value');
}

const mongoClient = new MongoClient(mongoUri);
let usersCollection;
let ordersCollection;
let orderCountersCollection;

const initialManager = {
	discordId: process.env.INITIAL_MANAGEMENT_DISCORD_ID || '669930616988368896',
	username: process.env.INITIAL_MANAGEMENT_USERNAME || 'xstreme'
};

const ORDER_STATUSES = ['Queued', 'In Progress', 'Testing', 'Awaiting Review', 'Completed'];

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.includes('replace')) {
	console.warn('Warning: set SESSION_SECRET in .env before deploying.');
}

// Sessions keep OAuth state and the authenticated Discord profile server-side; the browser gets only a cookie.
app.use(
	session({
		secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
		resave: false,
		saveUninitialized: false,
		cookie: {
			httpOnly: true,
			sameSite: 'lax',
			secure: secureSessionCookie,
			domain: process.env.SESSION_COOKIE_DOMAIN || undefined,
			maxAge: 7 * 24 * 60 * 60 * 1000
		}
	})
);

// Allow the configured SvelteKit origin to call Express with the session cookie during local cross-origin requests.
app.use((req, res, next) => {
	res.header('Access-Control-Allow-Origin', svelteOrigin);
	res.header('Access-Control-Allow-Credentials', 'true');
	res.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
	res.header('Access-Control-Allow-Headers', 'Content-Type');
	res.header('Vary', 'Origin');

	if (req.method === 'OPTIONS') {
		return res.sendStatus(204);
	}

	next();
});

// Stripe signatures are calculated over the exact raw body, so this endpoint must run before express.json().
app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
	const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

	// Without a configured signing secret, reject events rather than trusting unsigned payment notifications.
	if (!webhookSecret) {
		return res.status(503).json({ error: 'Stripe webhook verification is not configured.' });
	}

	// Verify origin/integrity before parsing or acting on an event from Stripe.
	if (!verifyStripeSignature(req.headers['stripe-signature'], req.body, webhookSecret)) {
		return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
	}

	let event;

	try {
		event = JSON.parse(req.body.toString('utf8'));
	} catch {
		return res.status(400).json({ error: 'Invalid Stripe webhook payload.' });
	}

	// Record successful asynchronous or immediate Checkout payments; expired sessions release their pending link.
	if (
		(event.type === 'checkout.session.completed' ||
			event.type === 'checkout.session.async_payment_succeeded') &&
		event.data?.object?.payment_status === 'paid'
	) {
		await markStripeCheckoutPaid(event.data.object);
	} else if (event.type === 'checkout.session.expired') {
		await markStripeCheckoutExpired(event.data?.object);
	}

	res.sendStatus(200);
});

app.use('/api', express.json({ limit: '16kb' }));

// SvelteKit uses this endpoint for public navigation and server-side authorization decisions.
app.get('/api/me', async (req, res) => {
	const user = req.session.user;

	// No session is a normal logged-out state, not an API failure.
	if (!user) {
		return res.json({ user: null });
	}

	// Discord identifies the user; MongoDB adds optional staff permissions and profile details.
	const staffProfile = await usersCollection.findOne(
		{ discordId: user.id },
		{ projection: { _id: 0, discordId: 1, username: 1, roles: 1 } }
	);

	res.json({
		user: {
			id: user.id,
			username: user.username,
			avatarUrl: getAvatarUrl(user),
			roles: staffProfile?.roles ?? emptyRoles(),
			staffProfile: staffProfile ?? null
		}
	});
});

app.get('/api/users', async (req, res) => {
	// All staff-directory reads are management-only, even if a caller bypasses the dashboard UI.
	if (!(await requireManagementAccess(req, res))) {
		return;
	}

	const users = await usersCollection
		.find({}, { projection: { _id: 0, discordId: 1, username: 1, roles: 1, createdAt: 1 } })
		.sort({ username: 1 })
		.toArray();

	res.json({ users });
});

app.post('/api/users', async (req, res) => {
	if (!(await requireManagementAccess(req, res))) {
		return;
	}

	const { discordId, username, roles } = req.body ?? {};

	// Reject malformed Discord IDs, blank/overlong names, or non-boolean role values before writing MongoDB.
	if (
		typeof discordId !== 'string' ||
		!/^\d{17,20}$/.test(discordId) ||
		typeof username !== 'string' ||
		username.trim().length === 0 ||
		username.trim().length > 64 ||
		!isValidRoles(roles)
	) {
		return res.status(400).json({ error: 'Enter a valid Discord ID, username, and set of role permissions.' });
	}

	const staffProfile = {
		discordId,
		username: username.trim(),
		roles,
		createdAt: new Date(),
		createdBy: req.session.user.id
	};

	try {
		await usersCollection.insertOne(staffProfile);
	} catch (error) {
		// MongoDB's unique Discord-ID index identifies duplicate staff profiles.
		if (error.code === 11000) {
			return res.status(409).json({ error: 'An account already exists for that Discord ID.' });
		}

		throw error;
	}

	res.status(201).json({ user: staffProfile });
});

app.patch('/api/users/:discordId', async (req, res) => {
	if (!(await requireManagementAccess(req, res))) {
		return;
	}

	const { discordId } = req.params;
	const { roles } = req.body ?? {};

	if (!/^\d{17,20}$/.test(discordId) || !isValidRoles(roles)) {
		return res.status(400).json({ error: 'Enter a valid Discord ID and set of role permissions.' });
	}

	const account = await usersCollection.findOne({ discordId });

	// A stale/nonexistent ID should not silently create or update a staff account.
	if (!account) {
		return res.status(404).json({ error: 'Staff account not found.' });
	}

	// Keep at least one manager so management permissions can still be administered.
	if (account.roles?.management && !roles.management) {
		const managerCount = await usersCollection.countDocuments({ 'roles.management': true });

		if (managerCount <= 1) {
			return res.status(409).json({ error: 'The last management account cannot lose management permission.' });
		}
	}

	const updatedRoles = {
		management: roles.management,
		development: roles.development,
		customerService: roles.customerService
	};

	await usersCollection.updateOne(
		{ discordId },
		{
			$set: {
				roles: updatedRoles,
				updatedAt: new Date(),
				updatedBy: req.session.user.id,
				updatedByUsername: req.session.user.username
			}
		}
	);

	res.json({ user: { discordId, username: account.username, roles: updatedRoles } });
});

app.delete('/api/users/:discordId', async (req, res) => {
	if (!(await requireManagementAccess(req, res))) {
		return;
	}

	const { discordId } = req.params;

	if (!/^\d{17,20}$/.test(discordId)) {
		return res.status(400).json({ error: 'Enter a valid Discord ID.' });
	}

	// The bootstrap manager is protected from deletion even if another manager attempts it.
	if (discordId === initialManager.discordId) {
		return res.status(409).json({ error: 'The configured initial management account cannot be removed.' });
	}

	const account = await usersCollection.findOne({ discordId });

	if (!account) {
		return res.status(404).json({ error: 'Staff account not found.' });
	}

	// Do not allow deletion of the final manager, which would lock out staff administration.
	if (account.roles?.management) {
		const managerCount = await usersCollection.countDocuments({ 'roles.management': true });

		if (managerCount <= 1) {
			return res.status(409).json({ error: 'The last management account cannot be removed.' });
		}
	}

	// Remove stale assignee links before deleting the account; customer/creator order data stays intact.
	await ordersCollection.updateMany(
		{ assignedTo: discordId },
		{
			$set: {
				assignedTo: null,
				assignedToUsername: null,
				updatedAt: new Date(),
				updatedBy: req.session.user.id,
				updatedByUsername: req.session.user.username
			}
		}
	);
	await usersCollection.deleteOne({ discordId });

	res.sendStatus(204);
});

// Order list API: applies session/role-based visibility and query filters before reading MongoDB.
app.get('/api/orders', async (req, res) => {
	if (!req.session.user) {
		return res.status(401).json({ error: 'Sign in to view orders.' });
	}

	const discordId = req.session.user.id;
	const isManagement = await hasManagementPermission(discordId);
	const isDeveloper = await hasDevelopmentPermission(discordId);
	// Developers see unassigned orders and their own work; customers see only their own orders.
	let orderFilter = isDeveloper
		? { $or: [{ assignedTo: null }, { assignedTo: discordId }] }
		: { customerId: discordId };

	// Management may widen the query, but assignee filters must still identify registered accounts.
	if (isManagement) {
		const requestedAssignee = req.query.assignedTo;

		// "all" removes the assignment restriction; "unassigned" selects orders without an assignee.
		if (requestedAssignee === undefined || requestedAssignee === 'all') {
			orderFilter = {};
		} else if (requestedAssignee === 'unassigned') {
			orderFilter = { assignedTo: null };
		} else {
			if (typeof requestedAssignee !== 'string' || !/^\d{17,20}$/.test(requestedAssignee)) {
				return res.status(400).json({ error: 'Select a valid order assignee filter.' });
			}

			const assignee = await usersCollection.findOne(
				{ discordId: requestedAssignee, 'roles.development': true },
				{ projection: { _id: 1 } }
			);

			if (!assignee) {
				return res.status(400).json({ error: 'The selected user is not a registered developer.' });
			}

			orderFilter = { assignedTo: requestedAssignee };
		}
	}

	// Status filtering is applied to either the user's visible orders or the manager's chosen order set.
	const requestedStatus = req.query.status;

	if (requestedStatus !== undefined && requestedStatus !== 'all') {
		if (typeof requestedStatus !== 'string' || !ORDER_STATUSES.includes(requestedStatus)) {
			return res.status(400).json({ error: 'Select a valid order status filter.' });
		}

		orderFilter.status = requestedStatus;
	}

	const orders = await ordersCollection
		.find(
			orderFilter,
			{
				projection: {
					createdBy: 1,
					createdByUsername: 1,
					assignedTo: 1,
					assignedToUsername: 1,
					customerId: 1,
					title: 1,
					description: 1,
					createdAt: 1,
					status: 1,
					referenceNumber: 1,
					amountMinor: 1,
					currency: 1,
					paymentStatus: 1,
					paidAmountMinor: 1,
					files: 1
				}
			}
		)
		.sort({ createdAt: -1 })
		.toArray();

	res.json({
		orders: orders.map(serializeOrder)
	});
});

app.post('/api/orders', async (req, res) => {
	const user = req.session.user;

	if (!user) {
		return res.status(401).json({ error: 'Sign in to create an order.' });
	}

	const isManagement = await hasManagementPermission(user.id);
	const isDeveloper = await hasDevelopmentPermission(user.id);
	if (!isManagement && !isDeveloper) {
		return res.status(403).json({ error: 'Management or developer permission is required to create orders.' });
	}

	const body = req.body ?? {};
	const { title, description, customerId, assignedTo } = body;

	if (
		typeof title !== 'string' ||
		title.trim().length === 0 ||
		title.trim().length > 120 ||
		typeof description !== 'string' ||
		description.trim().length === 0 ||
		description.trim().length > 5000 ||
		typeof customerId !== 'string' ||
		!/^\d{17,20}$/.test(customerId)
	) {
		return res.status(400).json({ error: 'Enter a valid order title, description, and customer Discord ID.' });
	}

	if (isDeveloper && !isManagement && (Object.hasOwn(body, 'totalAmount') || Object.hasOwn(body, 'assignedTo'))) {
		return res.status(403).json({ error: 'Developers cannot set an order total or choose another assignee.' });
	}

	const hasAmount = Object.hasOwn(body, 'totalAmount');
	const amountMinor = hasAmount ? parseAmountToMinorUnits(body.totalAmount) : null;

	if (hasAmount && amountMinor === null) {
		return res.status(400).json({ error: 'Enter a valid order total greater than zero.' });
	}

	const requestedAssignee = typeof assignedTo === 'string' ? assignedTo.trim() : '';
	if (assignedTo !== undefined && typeof assignedTo !== 'string') {
		return res.status(400).json({ error: 'Select a valid developer to assign the order to.' });
	}

	const assigneeId = isManagement ? requestedAssignee || null : user.id;
	let assigneeUsername = isManagement ? null : user.username;

	if (assigneeId && isManagement) {
		if (!/^\d{17,20}$/.test(assigneeId)) {
			return res.status(400).json({ error: 'Select a valid developer to assign the order to.' });
		}

		const assignee = await usersCollection.findOne(
			{ discordId: assigneeId, 'roles.development': true },
			{ projection: { _id: 0, username: 1 } }
		);

		if (!assignee) {
			return res.status(400).json({ error: 'The selected assignee is not a registered developer.' });
		}

		assigneeUsername = assignee.username;
	}

	// Allocate the reference atomically, then persist an initially unpaid order and empty file/payment lists.
	const referenceNumber = await nextOrderReferenceNumber();
	const order = {
		referenceNumber,
		title: title.trim(),
		description: description.trim(),
		customerId,
		createdBy: user.id,
		createdByUsername: user.username,
		assignedTo: assigneeId,
		assignedToUsername: assigneeUsername,
		status: ORDER_STATUSES[0],
		amountMinor,
		currency: orderCurrency,
		paymentStatus: 'unpaid',
		paidAmountMinor: 0,
		files: [],
		payments: [],
		createdAt: new Date(),
		updatedAt: new Date()
	};
	const result = await ordersCollection.insertOne(order);

	res.status(201).json({ order: serializeOrder({ _id: result.insertedId, ...order }) });
});

app.post('/api/orders/:orderId/claim', async (req, res) => {
	const user = req.session.user;

	if (!user) {
		return res.status(401).json({ error: 'Sign in to claim an order.' });
	}

	if (
		(await hasManagementPermission(user.id)) ||
		!(await hasDevelopmentPermission(user.id))
	) {
		return res.status(403).json({ error: 'Developer permission is required to claim an order.' });
	}

	const order = await findOrderById(req.params.orderId);
	if (!order) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	const result = await ordersCollection.updateOne(
		{ _id: order._id, assignedTo: null },
		{
			$set: {
				assignedTo: user.id,
				assignedToUsername: user.username,
				status: 'In Progress',
				updatedAt: new Date(),
				updatedBy: user.id,
				updatedByUsername: user.username
			}
		}
	);

	if (result.matchedCount === 0) {
		return res.status(409).json({ error: 'This order has already been claimed.' });
	}

	const claimedOrder = await ordersCollection.findOne({ _id: order._id });
	res.json({ order: serializeOrder(claimedOrder) });
});

// Order details are visible to management, the customer, the assigned developer, or developers browsing the queue.
app.get('/api/orders/:orderId', async (req, res) => {
	if (!req.session.user) {
		return res.status(401).json({ error: 'Sign in to view order details.' });
	}

	const order = await findOrderById(req.params.orderId);

	if (!order || !(await canViewOrder(req.session.user, order))) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	res.json({ order: serializeOrder(order) });
});

// Checkout creation permits one active checkout per provider while preventing duplicates for that provider.
app.post('/api/orders/:orderId/payment-links', async (req, res) => {
	const user = req.session.user;

	// Checkout requires a signed-in order participant; only the customer or management can initiate payment.
	if (!user) {
		return res.status(401).json({ error: 'Sign in to create a payment link.' });
	}

	const order = await findOrderById(req.params.orderId);

	if (!order || !(await canViewOrder(user, order))) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	if (!(await hasManagementPermission(user.id)) && order.customerId !== user.id) {
		return res.status(403).json({ error: 'Only management or the order customer can create a payment link.' });
	}

	const provider = req.body?.provider;

	if (provider !== 'stripe' && provider !== 'paypal') {
		return res.status(400).json({ error: 'Choose Stripe or PayPal.' });
	}

	// Refuse checkout when management has not set a positive amount or when this order is already settled.
	if (!Number.isSafeInteger(order.amountMinor) || order.amountMinor <= 0) {
		return res.status(409).json({ error: 'Management must set a valid order total before payment.' });
	}

	if (order.paymentStatus === 'paid') {
		return res.status(409).json({ error: 'This order has already been paid.' });
	}

	const attemptId = crypto.randomUUID();
	const paymentRecord = {
		provider,
		providerPaymentId: attemptId,
		url: null,
		status: 'creating',
		amountMinor: order.amountMinor,
		currency: order.currency ?? orderCurrency,
		createdAt: new Date()
	};
	// Reserve the provider atomically so concurrent requests cannot create duplicate links for it.
	const reservation = await ordersCollection.updateOne(
		{
			_id: order._id,
			amountMinor: order.amountMinor,
			paymentStatus: { $ne: 'paid' },
			payments: {
				$not: {
					$elemMatch: {
						provider,
						status: { $in: ['creating', 'pending'] }
					}
				}
			}
		},
		{ $push: { payments: paymentRecord } }
	);

	if (reservation.modifiedCount !== 1) {
		const latestOrder = await ordersCollection.findOne({ _id: order._id });
		const activePayment = latestOrder?.payments?.find((item) =>
			item.provider === provider && (item.status === 'creating' || item.status === 'pending')
		);

		if (activePayment?.status === 'pending') {
			return res.json({ paymentLink: { provider, url: activePayment.url } });
		}

		if (activePayment?.status === 'creating') {
			return res.status(409).json({
				error: `A ${provider} checkout is already being created for this order. Try again shortly.`
			});
		}

		if (latestOrder?.paymentStatus === 'paid') {
			return res.status(409).json({ error: 'This order has already been paid.' });
		}

		if (latestOrder?.amountMinor !== order.amountMinor) {
			return res.status(409).json({ error: 'The order total changed while the checkout was being created. Try again.' });
		}

		return res.status(409).json({ error: 'The order changed while its payment link was being created. Try again.' });
	}

	try {
		const payment = provider === 'stripe'
			? await createStripeCheckout(order)
			: await createPayPalOrder(order);
		const result = await ordersCollection.updateOne(
			{
				_id: order._id,
				payments: { $elemMatch: { providerPaymentId: attemptId, status: 'creating' } }
			},
			{
				$set: {
					'payments.$.providerPaymentId': payment.id,
					'payments.$.url': payment.url,
					'payments.$.status': 'pending'
				}
			}
		);

		if (result.modifiedCount !== 1) {
			throw new Error('Could not save the created payment link.');
		}

		res.status(201).json({
			paymentLink: {
				provider,
				url: payment.url,
				createdAt: paymentRecord.createdAt
			}
		});
	} catch (error) {
		await ordersCollection.updateOne(
			{
				_id: order._id,
				payments: { $elemMatch: { providerPaymentId: attemptId, status: 'creating' } }
			},
			{ $set: { 'payments.$.status': 'failed' } }
		);
		console.error(`Could not create ${provider} payment link.`, error);
		res.status(502).json({ error: `Could not create a ${provider} payment link. Check the provider configuration and try again.` });
	}
});

// Stripe's success redirect is not trusted by itself: retrieve the session from Stripe and compare
// its reference, amount, and currency before recording payment in MongoDB.
app.post('/api/orders/:orderId/payments/stripe/confirm', async (req, res) => {
	const user = req.session.user;

	if (!user) {
		return res.status(401).json({ error: 'Sign in to confirm the payment.' });
	}

	const order = await findOrderById(req.params.orderId);

	if (!order || !(await canViewOrder(user, order))) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	// Only confirm a Checkout Session that this order previously stored, then compare its live Stripe values.
	const sessionId = req.body?.sessionId;
	const payment = order.payments?.find(
		(item) => item.provider === 'stripe' && item.providerPaymentId === sessionId
	);

	if (typeof sessionId !== 'string' || !payment) {
		return res.status(404).json({ error: 'Stripe checkout session not found for this order.' });
	}

	try {
		const session = await getStripeCheckout(sessionId);

		if (
			session.client_reference_id !== getOrderReference(order) ||
			session.metadata?.orderId !== order._id.toHexString() ||
			session.metadata?.orderReference !== getOrderReference(order) ||
			session.amount_total !== payment.amountMinor ||
			session.currency?.toUpperCase() !== (payment.currency ?? orderCurrency).toUpperCase()
		) {
			return res.status(409).json({ error: 'The Stripe payment does not match this order.' });
		}

		if (session.payment_status === 'paid') {
			await markOrderPaid(order, payment, session.amount_total, session.currency.toUpperCase());
		}

		res.json({ paid: session.payment_status === 'paid' });
	} catch (error) {
		console.error('Could not confirm Stripe checkout.', error);
		res.status(502).json({ error: 'Could not confirm the Stripe payment. Please try again.' });
	}
});

// PayPal returns the buyer to the dashboard; capture and validate the payment with PayPal's API.
app.post('/api/orders/:orderId/payments/paypal/capture', async (req, res) => {
	const user = req.session.user;

	if (!user) {
		return res.status(401).json({ error: 'Sign in to capture the PayPal payment.' });
	}

	const order = await findOrderById(req.params.orderId);

	if (!order || !(await canViewOrder(user, order))) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	// Assigned staff may view an order but cannot collect its payment on behalf of the customer.
	if (!(await hasManagementPermission(user.id)) && order.customerId !== user.id) {
		return res.status(403).json({ error: 'Only the order customer or management can complete this payment.' });
	}

	const paypalOrderId = req.body?.paypalOrderId;
	const payment = order.payments?.find(
		(item) => item.provider === 'paypal' && item.providerPaymentId === paypalOrderId
	);

	if (typeof paypalOrderId !== 'string' || !payment) {
		return res.status(404).json({ error: 'PayPal order not found for this order.' });
	}

	if (order.paymentStatus === 'paid') {
		return res.json({ paid: true });
	}

	// Prevent capturing a stale PayPal checkout if the stored amount no longer matches its recorded amount.
	if (order.amountMinor !== payment.amountMinor) {
		return res.status(409).json({ error: 'The order total changed after this PayPal link was created.' });
	}

	try {
		const accessToken = await getPayPalAccessToken();
		const captureResponse = await fetch(
			`${getPayPalApiBase()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
			{
				method: 'POST',
				headers: {
					Authorization: `Bearer ${accessToken}`,
					'Content-Type': 'application/json'
				},
				body: '{}'
			}
		);
		const captureResult = await captureResponse.json();

		if (!captureResponse.ok) {
			throw new Error(`PayPal capture failed with status ${captureResponse.status}`);
		}

		const capture = captureResult.purchase_units?.[0]?.payments?.captures?.[0];

		if (
			capture?.status !== 'COMPLETED' ||
			parseAmountToMinorUnits(capture.amount?.value) !== payment.amountMinor ||
			capture.amount?.currency_code?.toUpperCase() !== (payment.currency ?? orderCurrency).toUpperCase()
		) {
			return res.status(409).json({ error: 'PayPal has not confirmed the expected payment for this order.' });
		}

		await markOrderPaid(order, payment, payment.amountMinor, payment.currency ?? orderCurrency, capture.id);
		res.json({ paid: true });
	} catch (error) {
		console.error('Could not capture PayPal order.', error);
		res.status(502).json({ error: 'Could not complete the PayPal payment. Please try again.' });
	}
});

// Order edit API: staff may update status when assigned; management may also edit details and totals.
app.patch('/api/orders/:orderId', async (req, res) => {
	const user = req.session.user;

	if (!user) {
		return res.status(401).json({ error: 'Sign in to update this order.' });
	}

	const order = await findOrderById(req.params.orderId);

	if (!order || !(await canViewOrder(user, order))) {
		return res.status(404).json({ error: 'Order not found.' });
	}

	const updates = req.body ?? {};
	const updateKeys = Object.keys(updates);
	const isManager = await hasManagementPermission(user.id);
	const allowedKeys = ['status', 'title', 'description', 'customerId', 'assignedTo', 'totalAmount'];

	if (updateKeys.some((key) => !allowedKeys.includes(key))) {
		return res.status(400).json({ error: 'The update contains unsupported fields.' });
	}

	const isDeveloper = await hasDevelopmentPermission(user.id);
	// Assigned developers can only change workflow status; management can change the order's other editable fields.
	if (!isManager && (!isDeveloper || order.assignedTo !== user.id || updateKeys.some((key) => key !== 'status'))) {
		return res.status(403).json({ error: 'Only managers can edit order details; assigned developers can update status.' });
	}

	const fieldsToSet = {};

	if (Object.hasOwn(updates, 'status')) {
		if (!ORDER_STATUSES.includes(updates.status)) {
			return res.status(400).json({ error: 'Select a valid order status.' });
		}

		fieldsToSet.status = updates.status;
	}

	if (isManager && Object.hasOwn(updates, 'title')) {
		if (typeof updates.title !== 'string' || updates.title.trim().length === 0 || updates.title.trim().length > 120) {
			return res.status(400).json({ error: 'Enter a valid order title.' });
		}

		fieldsToSet.title = updates.title.trim();
	}

	if (isManager && Object.hasOwn(updates, 'description')) {
		if (
			typeof updates.description !== 'string' ||
			updates.description.trim().length === 0 ||
			updates.description.trim().length > 5000
		) {
			return res.status(400).json({ error: 'Enter a valid order description.' });
		}

		fieldsToSet.description = updates.description.trim();
	}

	if (isManager && Object.hasOwn(updates, 'customerId')) {
		if (typeof updates.customerId !== 'string' || !/^\d{17,20}$/.test(updates.customerId)) {
			return res.status(400).json({ error: 'Enter a valid customer Discord ID.' });
		}

		fieldsToSet.customerId = updates.customerId;
	}

	if (isManager && Object.hasOwn(updates, 'assignedTo')) {
		if (typeof updates.assignedTo !== 'string') {
			return res.status(400).json({ error: 'Select a valid staff account.' });
		}

		const assigneeId = updates.assignedTo.trim();

		if (!assigneeId) {
			fieldsToSet.assignedTo = null;
			fieldsToSet.assignedToUsername = null;
		} else {
			if (!/^\d{17,20}$/.test(assigneeId)) {
				return res.status(400).json({ error: 'Select a valid staff account.' });
			}

			const assignee = await usersCollection.findOne(
				{ discordId: assigneeId, 'roles.development': true },
				{ projection: { _id: 0, username: 1 } }
			);

			if (!assignee) {
				return res.status(400).json({ error: 'The selected assignee is not a registered developer.' });
			}

			fieldsToSet.assignedTo = assigneeId;
			fieldsToSet.assignedToUsername = assignee.username;
		}
	}

	// Lock the total once checkout begins so the provider's amount cannot diverge from the order.
	if (isManager && Object.hasOwn(updates, 'totalAmount')) {
		const amountMinor = parseAmountToMinorUnits(updates.totalAmount);

		if (amountMinor === null) {
			return res.status(400).json({ error: 'Enter a valid order total greater than zero.' });
		}

		const activePayment = order.payments?.some(
			(payment) => payment.status === 'creating' || payment.status === 'pending' || payment.status === 'paid'
		);

		if (amountMinor !== order.amountMinor && activePayment) {
			return res.status(409).json({ error: 'The total cannot change after a payment link has been created.' });
		}

		if (amountMinor !== order.amountMinor) {
			fieldsToSet.amountMinor = amountMinor;
			fieldsToSet.currency = order.currency ?? orderCurrency;
			fieldsToSet.paymentStatus = 'unpaid';
			fieldsToSet.paidAmountMinor = 0;
		}
	}

	if (Object.keys(fieldsToSet).length === 0) {
		return res.status(400).json({ error: 'No valid order changes were provided.' });
	}

	fieldsToSet.updatedAt = new Date();
	fieldsToSet.updatedBy = user.id;
	fieldsToSet.updatedByUsername = user.username;

	await ordersCollection.updateOne({ _id: order._id }, { $set: fieldsToSet });

	res.json({ order: serializeOrder({ ...order, ...fieldsToSet }) });
});

async function requireManagementAccess(req, res) {
	if (!req.session.user) {
		res.status(401).json({ error: 'Sign in to manage staff accounts.' });
		return false;
	}

	if (!(await hasManagementPermission(req.session.user.id))) {
		res.status(403).json({ error: 'Management permission is required.' });
		return false;
	}

	return true;
}

// Read the current role from MongoDB on each request so revoked permissions take effect immediately.
async function hasManagementPermission(discordId) {
	const staffProfile = await usersCollection.findOne(
		{ discordId },
		{ projection: { _id: 0, 'roles.management': 1 } }
	);

	return staffProfile?.roles?.management === true;
}

async function hasDevelopmentPermission(discordId) {
	const staffProfile = await usersCollection.findOne(
		{ discordId },
		{ projection: { _id: 0, 'roles.development': 1 } }
	);

	return staffProfile?.roles?.development === true;
}

// Developers may view unassigned orders to claim them, but cannot access another customer's orders.
async function canViewOrder(user, order) {
	if (await hasManagementPermission(user.id)) {
		return true;
	}

	if (await hasDevelopmentPermission(user.id)) {
		return order.assignedTo === user.id || order.assignedTo === null || order.assignedTo === undefined;
	}

	return order.customerId === user.id;
}

async function findOrderById(orderId) {
	if (typeof orderId !== 'string' || !/^[\da-f]{24}$/i.test(orderId)) {
		return null;
	}

	return ordersCollection.findOne({ _id: new ObjectId(orderId) });
}

// MongoDB's atomic counter allocates sequential unique references across concurrent order requests.
async function nextOrderReferenceNumber() {
	const counter = await orderCountersCollection.findOneAndUpdate(
		{ _id: 'orders' },
		{ $inc: { sequence: 1 } },
		{ upsert: true, returnDocument: 'after' }
	);

	if (!counter || !Number.isSafeInteger(counter.sequence)) {
		throw new Error('Could not allocate an order reference number.');
	}

	return counter.sequence;
}

function getOrderReference(order) {
	return `#JX-${String(order.referenceNumber).padStart(4, '0')}`;
}

function parseAmountToMinorUnits(amount) {
	if (typeof amount !== 'string' && typeof amount !== 'number') {
		return null;
	}

	// Accept a plain decimal amount with at most two fractional digits, then use integer pence internally.
	const normalized = String(amount).trim();

	if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(normalized)) {
		return null;
	}

	const [whole, fraction = ''] = normalized.split('.');
	const minorUnits = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));

	return Number.isSafeInteger(minorUnits) && minorUnits > 0 ? minorUnits : null;
}

// Verify signed Stripe webhook requests using the raw request body before accepting payment events.
function verifyStripeSignature(signatureHeader, payload, secret) {
	if (typeof signatureHeader !== 'string' || !Buffer.isBuffer(payload)) {
		return false;
	}

	const entries = signatureHeader.split(',').map((entry) => entry.split('='));
	const timestamp = entries.find(([key]) => key === 't')?.[1];
	const signatures = entries.filter(([key]) => key === 'v1').map(([, value]) => value);

	if (!timestamp || !/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
		return false;
	}

	const expected = crypto
		.createHmac('sha256', secret)
		.update(`${timestamp}.${payload.toString('utf8')}`)
		.digest();

	return signatures.some((signature) => {
		if (!/^[\da-f]{64}$/i.test(signature)) {
			return false;
		}

		const supplied = Buffer.from(signature, 'hex');
		return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
	});
}

// Create a Stripe Checkout Session with the order reference in its description and metadata.
// Stripe returns the hosted checkout URL; its secret key is only used on this Express server.
async function createStripeCheckout(order) {
	const secretKey = process.env.STRIPE_SECRET_KEY;

	// Keep provider credentials on the server; SvelteKit receives only the resulting hosted URL.
	if (!secretKey) {
		throw new Error('Missing STRIPE_SECRET_KEY environment value.');
	}

	const reference = getOrderReference(order);
	const orderUrl = `${new URL(svelteOrigin).origin}/dashboard/orders/${order._id.toHexString()}`;
	const values = new URLSearchParams({
		mode: 'payment',
		'line_items[0][quantity]': '1',
		'line_items[0][price_data][currency]': (order.currency ?? orderCurrency).toLowerCase(),
		'line_items[0][price_data][unit_amount]': String(order.amountMinor),
		'line_items[0][price_data][product_data][name]': order.title,
		'line_items[0][price_data][product_data][description]': `Order ${reference}`,
		client_reference_id: reference,
		'metadata[orderId]': order._id.toHexString(),
		'metadata[orderReference]': reference,
		success_url: `${orderUrl}?session_id={CHECKOUT_SESSION_ID}`,
		cancel_url: `${orderUrl}?payment=cancelled`
	});
	const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${secretKey}`,
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: values
	});
	const result = await response.json();

	if (!response.ok || typeof result.id !== 'string' || typeof result.url !== 'string') {
		throw new Error(`Stripe checkout creation failed with status ${response.status}.`);
	}

	return { id: result.id, url: result.url };
}

async function getStripeCheckout(sessionId) {
	const secretKey = process.env.STRIPE_SECRET_KEY;

	if (!secretKey) {
		throw new Error('Missing STRIPE_SECRET_KEY environment value.');
	}

	const response = await fetch(
		`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
		{ headers: { Authorization: `Bearer ${secretKey}` } }
	);
	const result = await response.json();

	if (!response.ok) {
		throw new Error(`Stripe checkout lookup failed with status ${response.status}.`);
	}

	return result;
}

// Create a PayPal CAPTURE order and return its approval URL for the dashboard customer.
async function createPayPalOrder(order) {
	const accessToken = await getPayPalAccessToken();
	const reference = getOrderReference(order);
	const orderUrl = `${new URL(svelteOrigin).origin}/dashboard/orders/${order._id.toHexString()}`;
	const response = await fetch(`${getPayPalApiBase()}/v2/checkout/orders`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${accessToken}`,
			'Content-Type': 'application/json',
			'PayPal-Request-Id': crypto.randomUUID()
		},
		body: JSON.stringify({
			intent: 'CAPTURE',
			purchase_units: [
				{
					reference_id: reference,
					custom_id: reference,
					description: `Order ${reference}`,
					amount: {
						currency_code: order.currency ?? orderCurrency,
						value: formatAmount(order.amountMinor)
					}
				}
			],
			application_context: {
				user_action: 'PAY_NOW',
				return_url: `${orderUrl}?paypal=return`,
				cancel_url: `${orderUrl}?payment=cancelled`
			}
		})
	});
	const result = await response.json();
	const approvalLink = result.links?.find((link) => link.rel === 'approve' || link.rel === 'payer-action');

	if (!response.ok || typeof result.id !== 'string' || typeof approvalLink?.href !== 'string') {
		throw new Error(`PayPal order creation failed with status ${response.status}.`);
	}

	return { id: result.id, url: approvalLink.href };
}

async function getPayPalAccessToken() {
	const clientId = process.env.PAYPAL_CLIENT_ID;
	const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

	// PayPal client credentials are exchanged server-to-server for a short-lived access token.
	if (!clientId || !clientSecret) {
		throw new Error('Missing PayPal client credentials.');
	}

	const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
	const response = await fetch(`${getPayPalApiBase()}/v1/oauth2/token`, {
		method: 'POST',
		headers: {
			Authorization: `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: 'grant_type=client_credentials'
	});
	const result = await response.json();

	if (!response.ok || typeof result.access_token !== 'string') {
		throw new Error(`PayPal authentication failed with status ${response.status}.`);
	}

	return result.access_token;
}

function getPayPalApiBase() {
	const mode = (process.env.PAYPAL_MODE || 'sandbox').toLowerCase();

	// Restrict configuration to known API hosts so a typo cannot silently select an unintended endpoint.
	if (mode !== 'sandbox' && mode !== 'live') {
		throw new Error('PAYPAL_MODE must be sandbox or live.');
	}

	return mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}

function formatAmount(amountMinor) {
	return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, '0')}`;
}

// Both provider confirmation paths converge here after independently verifying payment with Stripe/PayPal.
// The matching payment and paid amount are then written to the order in MongoDB.
async function markOrderPaid(order, payment, amountMinor, currency, captureId) {
	if (
		amountMinor !== payment.amountMinor ||
		amountMinor !== order.amountMinor ||
		currency.toUpperCase() !== (payment.currency ?? orderCurrency).toUpperCase()
	) {
		throw new Error('The confirmed payment amount does not match the order.');
	}

	const fieldsToSet = {
		paymentStatus: 'paid',
		paidAmountMinor: amountMinor,
		paidAt: new Date(),
		'payments.$.status': 'paid'
	};

	if (captureId) {
		fieldsToSet['payments.$.providerCaptureId'] = captureId;
	}

	await ordersCollection.updateOne(
		{
			_id: order._id,
			payments: {
				$elemMatch: {
					provider: payment.provider,
					providerPaymentId: payment.providerPaymentId,
					amountMinor: payment.amountMinor
				}
			}
		},
		{ $set: fieldsToSet }
	);
}

async function markStripeCheckoutPaid(session) {
	const order = await findOrderById(session.metadata?.orderId);

	// Metadata/reference checks stop valid Stripe payments for another order being applied here.
	if (!order || getOrderReference(order) !== session.metadata?.orderReference) {
		console.warn('Ignoring Stripe payment for an unknown order reference.');
		return;
	}

	const payment = order.payments?.find(
		(item) => item.provider === 'stripe' && item.providerPaymentId === session.id
	);

	if (
		!payment ||
		session.client_reference_id !== getOrderReference(order) ||
		session.amount_total !== payment.amountMinor ||
		session.currency?.toUpperCase() !== (payment.currency ?? orderCurrency).toUpperCase()
	) {
		console.warn(`Ignoring Stripe payment that does not match order ${getOrderReference(order)}.`);
		return;
	}

	await markOrderPaid(order, payment, session.amount_total, session.currency.toUpperCase());
}

async function markStripeCheckoutExpired(session) {
	const order = await findOrderById(session?.metadata?.orderId);

	if (!order || getOrderReference(order) !== session.metadata?.orderReference) {
		return;
	}

	await ordersCollection.updateOne(
		{
			_id: order._id,
			paymentStatus: { $ne: 'paid' },
			payments: {
				$elemMatch: {
					provider: 'stripe',
					providerPaymentId: session.id,
					status: 'pending'
				}
			}
		},
		{ $set: { 'payments.$.status': 'expired' } }
	);
}

// Shape MongoDB documents into the API format used by the SvelteKit order list and detail pages.
function serializeOrder(order) {
	const { _id, ...details } = order;
	const latestPayment = details.payments?.at(-1);

	return {
		id: _id.toHexString(),
		...details,
		reference: getOrderReference(order),
		status: details.status ?? ORDER_STATUSES[0],
		customerId: details.customerId ?? '',
		amountMinor: Number.isSafeInteger(details.amountMinor) ? details.amountMinor : null,
		currency: details.currency ?? orderCurrency,
		paymentStatus: details.paymentStatus ?? 'unpaid',
		paidAmountMinor: Number.isSafeInteger(details.paidAmountMinor) ? details.paidAmountMinor : 0,
		fileCount: Array.isArray(details.files) ? details.files.length : 0,
		latestPaymentLink: latestPayment?.status === 'pending'
			? { provider: latestPayment.provider, url: latestPayment.url }
			: null
	};
}

function emptyRoles() {
	// A Discord user without a staff record receives an explicit all-false permissions object.
	return {
		management: false,
		development: false,
		customerService: false
	};
}

function isValidRoles(roles) {
	// Role flags must be booleans so client-supplied values cannot become truthy permissions.
	return (
		roles &&
		typeof roles.management === 'boolean' &&
		typeof roles.development === 'boolean' &&
		typeof roles.customerService === 'boolean'
	);
}

function requireDiscordConfig() {
	// OAuth routes fail clearly before redirecting if app credentials are missing.
	if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) {
		throw new Error('Missing Discord OAuth environment values');
	}
}

function escapeHtml(value) {
	// Escape dynamic text inserted into Express's small server-rendered login page.
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#039;');
}

function getAvatarUrl(user) {
	// Use a custom Discord avatar when present; otherwise derive Discord's default avatar index from the user ID.
	if (user.avatar) {
		return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
	}

	return `https://cdn.discordapp.com/embed/avatars/${(BigInt(user.id) >> 22n) % 6n}.png`;
}

// Preserve the original backend login page without overriding the SvelteKit homepage.
app.get('/backend-status', (req, res) => {
	const user = req.session.user;
	const errorMessage = req.query.error
		? escapeHtml(String(req.query.error).replaceAll('_', ' '))
		: '';

	const content = user
		? `
			<div class="profile">
				<img src="${escapeHtml(getAvatarUrl(user))}" alt="${escapeHtml(user.username)} avatar">
				<div>
					<span class="label">Logged in as</span>
					<strong>${escapeHtml(user.username)}</strong>
				</div>
			</div>
			<form action="/logout" method="POST">
				<button class="logout" type="submit">Log out</button>
			</form>
		`
		: '<a class="login" href="/login">Login with Discord</a>';

	res.type('html').send(`
		<!doctype html>
		<html lang="en">
			<head>
				<meta charset="UTF-8">
				<meta name="viewport" content="width=device-width, initial-scale=1.0">
				<title>Discord Login</title>
				<style>
					* { box-sizing: border-box; }
					body {
						margin: 0;
						min-height: 100vh;
						display: grid;
						place-items: center;
						background: #313338;
						color: #f2f3f5;
						font-family: system-ui, sans-serif;
					}
					main {
						width: min(420px, calc(100% - 32px));
						padding: 32px;
						border-radius: 16px;
						background: #2b2d31;
						text-align: center;
						box-shadow: 0 12px 32px rgb(0 0 0 / 25%);
					}
					h1 { margin: 0 0 24px; }
					.profile {
						display: flex;
						align-items: center;
						justify-content: center;
						gap: 14px;
						margin-bottom: 20px;
					}
					.profile img {
						width: 64px;
						height: 64px;
						border-radius: 50%;
					}
					.profile div {
						display: flex;
						flex-direction: column;
						align-items: flex-start;
					}
					.label { color: #b5bac1; font-size: 13px; }
					strong { font-size: 20px; }
					.login, .logout {
						display: inline-block;
						border: 0;
						border-radius: 8px;
						padding: 12px 18px;
						color: white;
						font: inherit;
						font-weight: 700;
						text-decoration: none;
						cursor: pointer;
					}
					.login { background: #5865f2; }
					.logout { background: #4e5058; }
					.error { color: #ffaaa5; }
				</style>
			</head>
			<body>
				<main>
					<h1>Discord Login</h1>
					${errorMessage ? `<p class="error">${errorMessage}</p>` : ''}
					${content}
				</main>
			</body>
		</html>
	`);
});

// Start Discord OAuth and save a random state value for callback verification.
app.get('/login', (req, res) => {
	try {
		requireDiscordConfig();

		// A one-time random state value binds the callback to this browser session and prevents login CSRF.
		const state = crypto.randomBytes(32).toString('hex');
		req.session.oauthState = state;

		const redirectUri =
			process.env.DISCORD_REDIRECT_URI ||
			`http://localhost:${port}/auth/discord/callback`;

		const params = new URLSearchParams({
			client_id: process.env.DISCORD_CLIENT_ID,
			redirect_uri: redirectUri,
			response_type: 'code',
			scope: 'identify',
			state
		});

		res.redirect(`https://discord.com/oauth2/authorize?${params}`);
	} catch (error) {
		res.status(500).send(error.message);
	}
});

// Discord sends users here after they authorize or cancel.
app.get('/auth/discord/callback', async (req, res, next) => {
	try {
		const code = req.query.code;
		const returnedState = req.query.state;

		// Reject missing codes or state mismatches before exchanging anything with Discord.
		if (
			!code ||
			typeof code !== 'string' ||
			!req.session.oauthState ||
			returnedState !== req.session.oauthState
		) {
			return res.redirect(`${svelteOrigin}/?error=invalid_oauth_state`);
		}

		delete req.session.oauthState;
		requireDiscordConfig();

		const redirectUri =
			process.env.DISCORD_REDIRECT_URI ||
			`http://localhost:${port}/auth/discord/callback`;

		// Exchange the one-time code for an access token.
		const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				client_id: process.env.DISCORD_CLIENT_ID,
				client_secret: process.env.DISCORD_CLIENT_SECRET,
				grant_type: 'authorization_code',
				code,
				redirect_uri: redirectUri
			})
		});

		if (!tokenResponse.ok) {
			return res.redirect(`${svelteOrigin}/?error=discord_login_failed`);
		}

		const tokenData = await tokenResponse.json();

		// The identify scope provides the user's ID, username, and avatar hash.
		const userResponse = await fetch('https://discord.com/api/users/@me', {
			headers: { Authorization: `Bearer ${tokenData.access_token}` }
		});

		if (!userResponse.ok) {
			return res.redirect(`${svelteOrigin}/?error=discord_profile_failed`);
		}

		const discordUser = await userResponse.json();
		req.session.user = {
			id: discordUser.id,
			username: discordUser.username,
			avatar: discordUser.avatar
		};

		// Return to SvelteKit; its server-side loads now read this Express session via the cookie.
		res.redirect(svelteOrigin);
	} catch (error) {
		next(error);
	}
});

app.post('/logout', (req, res) => {
	// Destroy the server-side session and clear its browser cookie before returning success.
	req.session.destroy((error) => {
		if (error) {
			console.error('Could not destroy the Express session.', error);
			return res.sendStatus(500);
		}

		res.clearCookie('connect.sid', {
			path: '/',
			domain: process.env.SESSION_COOKIE_DOMAIN || undefined,
			secure: secureSessionCookie,
			sameSite: 'lax',
			httpOnly: true
		});
		res.sendStatus(204);
	});
});

// Initialise database collections and SvelteKit after the listener is running.
// The readiness middleware above prevents requests from reaching uninitialised routes.
async function initialiseApp() {
	console.log('Connecting to MongoDB...');
	await mongoClient.connect();
	console.log('MongoDB connected successfully');
	usersCollection = mongoClient.db('Users').collection('users');
	await usersCollection.createIndex({ discordId: 1 }, { unique: true });
	await usersCollection.updateOne(
		{ discordId: initialManager.discordId },
		{
			$setOnInsert: {
				...initialManager,
				roles: { management: true, development: false, customerService: false },
				createdAt: new Date(),
				createdBy: 'bootstrap'
			}
		},
		{ upsert: true }
	);
	ordersCollection = mongoClient.db('orders').collection('orders');
	orderCountersCollection = mongoClient.db('orders').collection('counters');
	await ordersCollection.createIndex({ assignedTo: 1, createdAt: -1 });
	await ordersCollection.createIndex({ customerId: 1, createdAt: -1 });
	await ordersCollection.createIndex({ referenceNumber: 1 }, { unique: true, sparse: true });

	// Advance the counter past existing references and assign references to legacy orders before serving requests.
	const latestReferencedOrder = await ordersCollection
		.find({ referenceNumber: { $type: 'number' } })
		.sort({ referenceNumber: -1 })
		.limit(1)
		.next();
	await orderCountersCollection.updateOne(
		{ _id: 'orders' },
		{ $max: { sequence: latestReferencedOrder?.referenceNumber ?? 0 } },
		{ upsert: true }
	);

	const ordersWithoutReferences = ordersCollection
		.find({ referenceNumber: { $exists: false } })
		.sort({ createdAt: 1, _id: 1 });

	for await (const order of ordersWithoutReferences) {
		const referenceNumber = await nextOrderReferenceNumber();
		await ordersCollection.updateOne(
			{ _id: order._id, referenceNumber: { $exists: false } },
			{ $set: { referenceNumber } }
		);
	}

    console.log('MongoDB initialisation completed');

    if (!process.argv.includes('--dev')) {
        console.log('Loading SvelteKit frontend...');

        const { handler } = await import('../sveltekit/build/handler.js');
        app.use(handler);

        console.log('SvelteKit frontend loaded successfully');
    } else {
        console.log('Development mode: using Vite frontend');
    }

    appReady = true;
    console.log('JX Portal is ready');
}

// Start listening before any database or frontend initialisation awaits.
app.listen(port, '0.0.0.0', () => {
    console.log(`JX Portal listening on port ${port}`);

    initialiseApp().catch((error) => {
        startupFailed = true;
        console.error('Application initialisation failed:', error);
    });
});
