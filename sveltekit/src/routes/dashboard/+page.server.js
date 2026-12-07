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

	return { user };
}