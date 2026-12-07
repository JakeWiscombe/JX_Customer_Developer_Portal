import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import express from 'express';
import session from 'express-session';
import { MongoClient, ObjectId } from 'mongodb';

// Load the .env file located beside this server.js file.
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '.env') });

const app = express();
const port = Number(process.env.PORT || 3000);
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
let ordersCollection;
let ordersConnectionPromise;

// Discord must be configured with this same URL as an allowed OAuth redirect.
const redirectUri =
    process.env.DISCORD_REDIRECT_URI ||
    `http://localhost:${port}/auth/discord/callback`;

// Fail early with a clear message if required configuration is missing.
if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) {
    throw new Error('Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET in .env');
}
if (!process.env.SESSION_SECRET) {
    throw new Error('Set SESSION_SECRET in .env');
}

app.use(express.json({ limit: '16kb' }));

// Let the frontend make requests to this server and include its session cookie.
app.use((req, res, next) => {
    if (req.headers.origin === frontendOrigin) {
        res.setHeader('Access-Control-Allow-Origin', frontendOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    // Browsers send OPTIONS requests to check whether a cross-origin request is allowed.
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

// Keep OAuth state and the signed-in user in a server-side session.
// The browser receives only the session cookie, not the user data itself.
app.use(
    session({
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true, // Prevent client-side JavaScript from reading the cookie.
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production', // HTTPS is required in production.
            maxAge: 7 * 24 * 60 * 60 * 1000
        }
    })
);

function saveSession(sessionToSave) {
    return new Promise((resolve, reject) => {
        sessionToSave.save((error) => (error ? reject(error) : resolve()));
    });
}

async function refreshDiscordAccessToken(req) {
    if (!req.session.discordRefreshToken) {
        throw new Error('Discord login must be renewed to check guild roles');
    }

    const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: process.env.DISCORD_CLIENT_ID,
            client_secret: process.env.DISCORD_CLIENT_SECRET,
            grant_type: 'refresh_token',
            refresh_token: req.session.discordRefreshToken
        })
    });

    if (!tokenResponse.ok) {
        throw new Error(`Could not refresh the Discord session (status ${tokenResponse.status})`);
    }

    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token || !tokenData.expires_in) {
        throw new Error('Discord returned an incomplete OAuth token response');
    }

    req.session.discordAccessToken = tokenData.access_token;
    req.session.discordRefreshToken = tokenData.refresh_token || req.session.discordRefreshToken;
    req.session.discordTokenExpiresAt = Date.now() + tokenData.expires_in * 1000;
    await saveSession(req.session);
    return tokenData.access_token;
}

async function getDiscordAccessToken(req) {
    if (
        req.session.discordAccessToken &&
        req.session.discordTokenExpiresAt > Date.now() + 60_000
    ) {
        return req.session.discordAccessToken;
    }

    return refreshDiscordAccessToken(req);
}

async function fetchDiscordGuildMember(accessToken) {
    const response = await fetch(
        `https://discord.com/api/users/@me/guilds/${process.env.DISCORD_GUILD_ID}/member`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (response.status === 401) {
        return { status: 401 };
    }
    if (response.status === 404) {
        return { roles: [] };
    }
    if (!response.ok) {
        throw new Error(`Could not load Discord guild roles (status ${response.status})`);
    }

    return response.json();
}

async function getDiscordGuildRoles(req) {
    if (!process.env.DISCORD_GUILD_ID) {
        throw new Error('Set DISCORD_GUILD_ID in .env to check developer and management roles');
    }

    let accessToken = await getDiscordAccessToken(req);
    let member = await fetchDiscordGuildMember(accessToken);

    if (member.roles === undefined && member.status === 401) {
        accessToken = await refreshDiscordAccessToken(req);
        member = await fetchDiscordGuildMember(accessToken);
    }

    if (!Array.isArray(member.roles)) {
        throw new Error('Discord returned an invalid guild member response');
    }

    return member.roles;
}

async function requireOrderAccess(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({ error: 'Please log in to access orders.' });
    }
    if (!req.session.discordAccessToken && !req.session.discordRefreshToken) {
        return res.status(401).json({ error: 'Please log in again to grant guild access.' });
    }
    if (!process.env.DEVELOPMENT_TEAM_ID || !process.env.MANAGEMENT_TEAM_ID) {
        return next(new Error('Set DEVELOPMENT_TEAM_ID and MANAGEMENT_TEAM_ID in .env'));
    }

    try {
        const roleIds = await getDiscordGuildRoles(req);
        req.orderAccess = {
            isDeveloper: roleIds.includes(process.env.DEVELOPMENT_TEAM_ID),
            isManagement: roleIds.includes(process.env.MANAGEMENT_TEAM_ID)
        };
        next();
    } catch (error) {
        next(error);
    }
}

function serializeOrder(order) {
    const { _id, ...fields } = order;
    return { id: _id.toString(), ...fields };
}

async function requireOrdersDatabase(req, res, next) {
    try {
        await connectToMongo();
        next();
    } catch (error) {
        console.error('MongoDB is unavailable for order requests.', error);
        res.status(503).json({
            error: 'Order storage is unavailable. Check MONGODB_URI and MongoDB network access.'
        });
    }
}

// Begin login by redirecting the user to Discord's authorization page.
app.get('/login', (req, res, next) => {
    try {
        // Save a random value in the session to verify the callback came from this login.
        const state = crypto.randomBytes(32).toString('hex');
        req.session.oauthState = state;

        const params = new URLSearchParams({
            client_id: process.env.DISCORD_CLIENT_ID,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: 'identify guilds.members.read',
            state
        });

        res.redirect(`https://discord.com/oauth2/authorize?${params}`);
    } catch (error) {
        next(error);
    }
});

// Discord redirects here after the user approves or cancels login.
app.get('/auth/discord/callback', async (req, res, next) => {
    try {
        // Send the user back to the frontend if they cancelled authorization.
        if (req.query.error) {
            return res.redirect(`${frontendOrigin}/?error=discord_login_cancelled`);
        }

        const { code, state } = req.query;

        // Check the authorization code and state before making requests to Discord.
        // Matching state helps protect the login flow from cross-site request forgery.
        if (
            typeof code !== 'string' ||
            typeof state !== 'string' ||
            !req.session.oauthState ||
            state !== req.session.oauthState
        ) {
            return res.redirect(`${frontendOrigin}/?error=invalid_oauth_state`);
        }

        // The state is one-time-use; remove it before continuing.
        delete req.session.oauthState;

        // Exchange Discord's temporary authorization code for an access token.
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
            return res.redirect(`${frontendOrigin}/?error=discord_login_failed`);
        }

        const tokenData = await tokenResponse.json();
        if (!tokenData.access_token || !tokenData.refresh_token || !tokenData.expires_in) {
            return res.redirect(`${frontendOrigin}/?error=discord_login_failed`);
        }

        // Use the access token to retrieve the Discord user's basic profile.
        const userResponse = await fetch('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });

        if (!userResponse.ok) {
            return res.redirect(`${frontendOrigin}/?error=discord_profile_failed`);
        }

        const discordUser = await userResponse.json();

        // Create a fresh session after login to reduce the risk of session fixation.
        await new Promise((resolve, reject) => {
            req.session.regenerate((error) => (error ? reject(error) : resolve()));
        });

        // Save only the profile details this app needs in the session.
        req.session.user = {
            id: discordUser.id,
            username: discordUser.username,
            avatar: discordUser.avatar
        };
        req.session.discordAccessToken = tokenData.access_token;
        req.session.discordRefreshToken = tokenData.refresh_token;
        req.session.discordTokenExpiresAt = Date.now() + tokenData.expires_in * 1000;

        // Save the session before redirecting, so the browser receives the updated cookie.
        await saveSession(req.session);

        // Return to the frontend now that the user is signed in.
        res.redirect(frontendOrigin);
    } catch (error) {
        next(error);
    }
});

// Let the frontend check whether the current browser session is signed in.
app.get('/api/me', (req, res) => {
    res.json({ user: req.session.user || null });
});

app.get('/api/orders', requireOrdersDatabase, requireOrderAccess, async (req, res, next) => {
    try {
        const { id } = req.session.user;
        const { isDeveloper, isManagement } = req.orderAccess;
        const filter = isManagement
            ? {}
            : isDeveloper
              ? { $or: [{ developerDiscordId: null }, { developerDiscordId: id }] }
              : { $or: [{ createdByDiscordId: id }, { customerDiscordId: id }] };

        const orders = await ordersCollection.find(filter).sort({ createdAt: -1 }).toArray();
        res.json({
            orders: orders.map(serializeOrder),
            isDeveloper,
            isManagement
        });
    } catch (error) {
        next(error);
    }
});

app.post('/api/orders', requireOrdersDatabase, requireOrderAccess, async (req, res, next) => {
    try {
        const { title, description, price, exclusive, customerDiscordId } = req.body ?? {};
        const cleanTitle = typeof title === 'string' ? title.trim() : '';
        const cleanDescription = typeof description === 'string' ? description.trim() : '';

        if (!cleanTitle || cleanTitle.length > 120) {
            return res.status(400).json({ error: 'Title must be between 1 and 120 characters.' });
        }
        if (!cleanDescription || cleanDescription.length > 5000) {
            return res.status(400).json({ error: 'Description must be between 1 and 5000 characters.' });
        }
        if (
            typeof price !== 'number' ||
            !Number.isFinite(price) ||
            price < 0 ||
            price * 100 > Number.MAX_SAFE_INTEGER
        ) {
            return res.status(400).json({ error: 'Price must be a non-negative number.' });
        }
        if (typeof exclusive !== 'boolean') {
            return res.status(400).json({ error: 'Choose whether the order is exclusive.' });
        }

        const customerId =
            req.orderAccess.isManagement && typeof customerDiscordId === 'string' && customerDiscordId.trim()
                ? customerDiscordId.trim()
                : req.session.user.id;

        if (!/^\d{17,20}$/.test(customerId)) {
            return res.status(400).json({ error: 'Customer Discord ID must be a valid Discord ID.' });
        }

        const order = {
            title: cleanTitle,
            description: cleanDescription,
            price: Math.round(price * 100) / 100,
            exclusive,
            createdAt: new Date(),
            status: 'open',
            developerDiscordId: null,
            customerDiscordId: customerId,
            createdByDiscordId: req.session.user.id
        };

        const result = await ordersCollection.insertOne(order);
        res.status(201).json({ order: serializeOrder({ ...order, _id: result.insertedId }) });
    } catch (error) {
        next(error);
    }
});

app.post('/api/orders/:id/take', requireOrdersDatabase, requireOrderAccess, async (req, res, next) => {
    if (!req.orderAccess.isDeveloper) {
        return res.status(403).json({ error: 'Only developers can take an order.' });
    }
    if (!/^[\da-f]{24}$/i.test(req.params.id)) {
        return res.status(400).json({ error: 'Invalid order ID.' });
    }

    try {
        const result = await ordersCollection.updateOne(
            { _id: new ObjectId(req.params.id), developerDiscordId: null },
            {
                $set: {
                    developerDiscordId: req.session.user.id,
                    status: 'in_progress'
                }
            }
        );

        if (result.modifiedCount !== 1) {
            return res.status(409).json({ error: 'This order has already been taken or is unavailable.' });
        }

        res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

// Sign out by deleting the server-side session and clearing its cookie.
app.post('/logout', (req, res, next) => {
    req.session.destroy((error) => {
        if (error) return next(error);

        res.clearCookie('connect.sid', { path: '/' });
        res.sendStatus(204);
    });
});

// Handle unexpected errors from the routes above.
app.use((error, req, res, next) => {
    console.error(error);

    // If a response has already started, pass the error to Express's default handler.
    if (res.headersSent) return next(error);
    res.status(500).send('Server error');
});

// Keep login available even when MongoDB is temporarily unavailable.
async function connectToMongo() {
    if (ordersCollection) return ordersCollection;
    if (!ordersConnectionPromise) {
        ordersConnectionPromise = initializeMongo().finally(() => {
            ordersConnectionPromise = undefined;
        });
    }

    return ordersConnectionPromise;
}

async function initializeMongo() {
    if (!process.env.MONGODB_URI) {
        throw new Error('Set MONGODB_URI in .env to enable order storage');
    }

    const mongoClient = new MongoClient(process.env.MONGODB_URI, {
        serverSelectionTimeoutMS: 5000
    });
    await mongoClient.connect();
    const database = mongoClient.db();
    const collection = database.collection('orders');
    await Promise.all([
        collection.createIndex({ createdAt: -1 }),
        collection.createIndex({ createdByDiscordId: 1, customerDiscordId: 1 }),
        collection.createIndex({ developerDiscordId: 1 })
    ]);

    ordersCollection = collection;
    console.log('Connected to MongoDB order storage.');
}

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});

connectToMongo().catch((error) => {
    console.error('Could not connect to MongoDB order storage.', error);
});