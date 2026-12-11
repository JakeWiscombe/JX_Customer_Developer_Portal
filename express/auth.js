import crypto from 'node:crypto';

// -------------------------
// DISCORD PROFILE HELPER
// -------------------------
function requireDiscordConfig() {
	// OAuth routes fail clearly before redirecting if app credentials are missing.
	if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) {
		throw new Error('Missing Discord OAuth environment values');
	}
}

export function getAvatarUrl(user) {
	// Use a custom Discord avatar when present; otherwise derive Discord's default avatar index from the user ID.
	if (user.avatar) {
		return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
	}

	return `https://cdn.discordapp.com/embed/avatars/${(BigInt(user.id) >> 22n) % 6n}.png`;
}

// -------------------------
// AUTHENTICATION ROUTES
// -------------------------
export function registerAuthRoutes(app, { port, svelteOrigin, secureSessionCookie }) {

	
	// -------------------------
	// DISCORD LOGIN
	// -------------------------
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


	
	// -------------------------
	// DISCORD LOGOUT
	// -------------------------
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
}
