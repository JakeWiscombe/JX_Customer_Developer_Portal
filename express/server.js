import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import express from 'express';
import session from 'express-session';
import { MongoClient } from 'mongodb';
import { createOrderApi } from './orders.js';
import { getAvatarUrl, registerAuthRoutes } from './auth.js';

// -------------------------
// APPLICATION SETUP
// -------------------------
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

const orderCollections = {
	get usersCollection() { return usersCollection; },
	get ordersCollection() { return ordersCollection; },
	get orderCountersCollection() { return orderCountersCollection; }
};

const orderApi = createOrderApi({
	collections: orderCollections,
	hasManagementPermission,
	hasDevelopmentPermission,
	svelteOrigin,
	orderCurrency,
	orderStatuses: ORDER_STATUSES
});

// -------------------------
// SESSION AND API MIDDLEWARE
// -------------------------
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

orderApi.registerStripeWebhook(app, express);

app.use('/api', express.json({ limit: '16kb' }));

// -------------------------
// SESSION AND STAFF API
// -------------------------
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

// -------------------------
// ORDER ROUTES (orders.js)
// -------------------------
orderApi.registerRoutes(app);

// -------------------------
// SHARED PERMISSION AND ACCOUNT HELPERS
// -------------------------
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

// -------------------------
// AUTH ROUTES (auth.js)
// -------------------------
registerAuthRoutes(app, { port, svelteOrigin, secureSessionCookie });

// -------------------------
// DATABASE AND FRONTEND STARTUP
// -------------------------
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
		const referenceNumber = await orderApi.nextOrderReferenceNumber();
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
