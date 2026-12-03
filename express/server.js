import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import express from 'express';
import session from 'express-session';

// Load the .env file located beside this server.js file.
dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '.env') });

const app = express();
const port = Number(process.env.PORT || 3000);
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';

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
            scope: 'identify',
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

        // Save the session before redirecting, so the browser receives the updated cookie.
        await new Promise((resolve, reject) => {
            req.session.save((error) => (error ? reject(error) : resolve()));
        });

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

// Start listening for requests.
app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});