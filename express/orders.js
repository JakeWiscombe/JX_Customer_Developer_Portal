import { ObjectId } from 'mongodb';
import { createPaymentApi } from './payments.js';

// -------------------------
// ORDER API FACTORY
// -------------------------
export function createOrderApi({
	collections,
	hasManagementPermission,
	hasDevelopmentPermission,
	svelteOrigin,
	orderCurrency,
	orderStatuses
}) {
	const paymentApi = createPaymentApi({
		collections,
		hasManagementPermission,
		canViewOrder,
		findOrderById,
		getOrderReference,
		parseAmountToMinorUnits,
		svelteOrigin,
		orderCurrency
	});

	function registerStripeWebhook(app, express) {
		paymentApi.registerStripeWebhook(app, express);
	}

	function registerRoutes(app) {
		// -------------------------
		// LOAD ORDER LIST
		// -------------------------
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

					const assignee = await collections.usersCollection.findOne(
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
				if (typeof requestedStatus !== 'string' || !orderStatuses.includes(requestedStatus)) {
					return res.status(400).json({ error: 'Select a valid order status filter.' });
				}

				orderFilter.status = requestedStatus;
			}

			const orders = await collections.ordersCollection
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

		// -------------------------
		// ORDER CREATE
		// -------------------------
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

				const assignee = await collections.usersCollection.findOne(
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
				status: orderStatuses[0],
				amountMinor,
				currency: orderCurrency,
				paymentStatus: 'unpaid',
				paidAmountMinor: 0,
				files: [],
				payments: [],
				createdAt: new Date(),
				updatedAt: new Date()
			};
			const result = await collections.ordersCollection.insertOne(order);

			res.status(201).json({ order: serializeOrder({ _id: result.insertedId, ...order }) });
		});

		// -------------------------
		// CLAIM ORDER
		// -------------------------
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

			const result = await collections.ordersCollection.updateOne(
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

			const claimedOrder = await collections.ordersCollection.findOne({ _id: order._id });
			res.json({ order: serializeOrder(claimedOrder) });
		});

		// -------------------------
		// LOAD ORDER DETAILS
		// -------------------------
		// Details are visible to management, the customer, the assigned developer, or developers browsing the queue.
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

		paymentApi.registerRoutes(app);

		// -------------------------
		// UPDATE ORDER STATUS AND DETAILS
		// -------------------------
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
				if (!orderStatuses.includes(updates.status)) {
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

					const assignee = await collections.usersCollection.findOne(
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

			await collections.ordersCollection.updateOne({ _id: order._id }, { $set: fieldsToSet });

			res.json({ order: serializeOrder({ ...order, ...fieldsToSet }) });
		});
	}

	// -------------------------
	// ORDER LOOKUP, REFERENCES, AND AMOUNT HELPERS
	// -------------------------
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

		return collections.ordersCollection.findOne({ _id: new ObjectId(orderId) });
	}

	// MongoDB's atomic counter allocates sequential unique references across concurrent order requests.
	async function nextOrderReferenceNumber() {
		const counter = await collections.orderCountersCollection.findOneAndUpdate(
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

	// -------------------------
	// FORMAT ORDER RESPONSE FOR THE FRONTEND
	// -------------------------
	function serializeOrder(order) {
		const { _id, ...details } = order;
		const latestPayment = details.payments?.at(-1);

		return {
			id: _id.toHexString(),
			...details,
			reference: getOrderReference(order),
			status: details.status ?? orderStatuses[0],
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

	return { registerStripeWebhook, registerRoutes, nextOrderReferenceNumber };
}
