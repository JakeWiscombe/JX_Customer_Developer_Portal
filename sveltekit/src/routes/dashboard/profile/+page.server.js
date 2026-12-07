import { redirect } from '@sveltejs/kit';

export async function load({ request, fetch }) {
	const response = await fetch('http://localhost:3000/api/me', {
		headers: {
			cookie: request.headers.get('cookie') ?? ''
		}
	});

	if (!response.ok) {
		throw new Error(`Could not load the Discord session (status ${response.status})`);
	}

	const { user } = await response.json();

	if (!user) {
		throw redirect(303, '/');
	}

	const avatarUrl = user.avatar
		? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}`
		: `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;

	return { user: { ...user, avatarUrl } };
}