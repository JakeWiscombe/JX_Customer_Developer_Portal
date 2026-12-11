import crypto from 'node:crypto';

// -------------------------
// PAYMENT API FACTORY
// -------------------------
export function createPaymentApi({
	collections,
	hasManagementPermission,
	canViewOrder,
	findOrderById,
	getOrderReference,
	parseAmountToMinorUnits,
	svelteOrigin,
	orderCurrency
}) {
	function registerStripeWebhook(app, express) {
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
	}

	function registerRoutes(app) {
		// -------------------------
		// CREATE PAYMENT LINK
		// -------------------------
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
			const reservation = await collections.ordersCollection.updateOne(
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
				const latestOrder = await collections.ordersCollection.findOne({ _id: order._id });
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
				const result = await collections.ordersCollection.updateOne(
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
				await collections.ordersCollection.updateOne(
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

		// -------------------------
		// CONFIRM STRIPE PAYMENT
		// -------------------------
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
		// -------------------------
		// CAPTURE PAYPAL PAYMENT
		// -------------------------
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
	}

	// -------------------------
	// PAYMENT PROVIDER HELPERS
	// -------------------------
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

	// -------------------------
	// PAYMENT STATUS UPDATES IN MONGODB
	// -------------------------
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

		await collections.ordersCollection.updateOne(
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

		await collections.ordersCollection.updateOne(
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

	return { registerStripeWebhook, registerRoutes };
}
