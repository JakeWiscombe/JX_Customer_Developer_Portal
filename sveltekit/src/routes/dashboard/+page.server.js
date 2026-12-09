
import { redirect } from '@sveltejs/kit';
import { expressApiUrl } from '../../lib/server/api.js';

export async function load({ request }) {
    const response = await globalThis.fetch(`${expressApiUrl}/api/me`, {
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
