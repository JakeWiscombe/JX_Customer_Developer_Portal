import { error, fail, redirect } from '@sveltejs/kit';
import { expressApiUrl } from '../../../../lib/server/api.js';

/** @typedef {{ discordId: string, username: string, roles?: { development?: boolean } }} DeveloperAccount */

// Load the order from Express and forward the user's session for access checks.
export async function load({ fetch, request, params }) {
	const cookie = request.headers.get('cookie');
	const headers = cookie ? { cookie } : undefined;
	const sessionResponse = await fetch(`${expressApiUrl}/api/me`, { headers });

	if (!sessionResponse.ok) {
		error(502, `Could not load the Discord session (status ${sessionResponse.status})`);
	}

	const { user } = await sessionResponse.json();

	// Redirect anonymous visitors to Express, which starts Discord OAuth and creates the session.
	if (!user) {
		redirect(302, '/login');
	}

	const orderResponse = await fetch(
		`${expressApiUrl}/api/orders/${encodeURIComponent(params.id)}`,
		{ headers }
	);

	if (orderResponse.status === 404) {
		error(404, 'Order not found.');
	}

	if (!orderResponse.ok) {
		error(502, `Could not load order details (status ${orderResponse.status})`);
	}

	const { order } = await orderResponse.json();
	/** @type {DeveloperAccount[]} */
	let users = [];

	// Only managers need the staff directory because only they can reassign an order.
	if (user.roles?.management) {
		const usersResponse = await fetch(`${expressApiUrl}/api/users`, { headers });

		if (!usersResponse.ok) {
			error(502, `Could not load staff accounts (status ${usersResponse.status})`);
		}

		const result = /** @type {{ users: DeveloperAccount[] }} */ (await usersResponse.json());
		users = result.users.filter((account) => account.roles?.development === true);
	}

	return {
		user,
		order,
		users,
		// These flags control which forms are rendered; Express repeats these checks on every write request.
		canUpdateStatus:
			user.roles?.management === true ||
			(user.roles?.development === true && order.assignedTo === user.id),
		canClaimOrder:
			user.roles?.management !== true &&
			user.roles?.development === true &&
			!order.assignedTo,
	};
}

/**
 * Forwards status and management edits to the Express order endpoint, preserving session
 * authentication and translating API errors into SvelteKit form results.
 * @param {import('@sveltejs/kit').RequestEvent<{ id: string }>} event
 * @param {Record<string, string>} values
 * @param {string} successMessage
 */
async function updateOrder(event, values, successMessage) {
	const cookie = event.request.headers.get('cookie');
	const response = await globalThis.fetch(
		`${expressApiUrl}/api/orders/${encodeURIComponent(event.params.id)}`,
		{
			method: 'PATCH',
			headers: {
				...(cookie ? { cookie } : {}),
				'content-type': 'application/json'
			},
			body: JSON.stringify(values)
		}
	);

	if (!response.ok) {
		const result = response.headers.get('content-type')?.includes('application/json')
			? await response.json()
			: null;

		return fail(response.status, {
			error: result?.error ?? `Could not update the order (status ${response.status}).`,
			values
		});
	}

	return { success: successMessage };
}

export const actions = {
	// Each action is bound to a form in [id]/+page.svelte and delegates authorization and persistence to Express.
	// An update is allowed for assigned staff status changes or management edits; Express enforces the rule.
	claimOrder: async (event) => {
		const cookie = event.request.headers.get('cookie');
		const response = await globalThis.fetch(
			`${expressApiUrl}/api/orders/${encodeURIComponent(event.params.id)}/claim`,
			{
				method: 'POST',
				headers: cookie ? { cookie } : undefined
			}
		);

		if (!response.ok) {
			const result = response.headers.get('content-type')?.includes('application/json')
				? await response.json()
				: null;
			return fail(response.status, {
				error: result?.error ?? `Could not claim the order (status ${response.status}).`
			});
		}

		redirect(303, `/dashboard/orders/${encodeURIComponent(event.params.id)}`);
	},
	updateStatus: async (event) => {
		const formData = await event.request.formData();
		return updateOrder(event, { status: String(formData.get('status') ?? '') }, 'Order status updated.');
	},
	editDetails: async (event) => {
		const formData = await event.request.formData();
		return updateOrder(
			event,
			{
				title: String(formData.get('title') ?? '').trim(),
				description: String(formData.get('description') ?? '').trim(),
				customerId: String(formData.get('customerId') ?? '').trim(),
				assignedTo: String(formData.get('assignedTo') ?? '').trim(),
				totalAmount: String(formData.get('totalAmount') ?? '').trim()
			},
			'Order details updated.'
		);
	},
};
