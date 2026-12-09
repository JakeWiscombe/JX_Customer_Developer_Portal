import { error, fail, redirect } from '@sveltejs/kit';

const runtime = /** @type {typeof globalThis & { process?: { env?: { EXPRESS_API_URL?: string } } }} */ (globalThis);
const expressApiUrl = (runtime.process?.env?.EXPRESS_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const orderStatuses = ['Queued', 'In Progress', 'Testing', 'Awaiting Review', 'Completed'];

/** @typedef {{ discordId: string, username: string, roles?: { development?: boolean } }} DeveloperAccount */

export async function load({ fetch, request, url }) {
	const cookie = request.headers.get('cookie');
	const headers = cookie ? { cookie } : undefined;
	const sessionResponse = await fetch(`${expressApiUrl}/api/me`, { headers });

	if (!sessionResponse.ok) {
		error(502, `Could not load the Discord session (status ${sessionResponse.status}).`);
	}

	const { user } = await sessionResponse.json();
	if (!user) {
		redirect(302, `${expressApiUrl}/login`);
	}

	const isManagement = user.roles?.management === true;
	/** @type {DeveloperAccount[]} */
	let users = [];
	let selectedAssignee = 'all';
	let selectedStatus = 'all';

	if (isManagement) {
		const usersResponse = await fetch(`${expressApiUrl}/api/users`, { headers });
		if (!usersResponse.ok) {
			error(502, `Could not load staff accounts (status ${usersResponse.status}).`);
		}
		const result = /** @type {{ users: DeveloperAccount[] }} */ (await usersResponse.json());
		users = result.users.filter((account) => account.roles?.development === true);

		selectedAssignee = url.searchParams.get('assignedTo') || 'all';
		selectedStatus = url.searchParams.get('status') || 'all';
		if (
			selectedAssignee !== 'all' &&
			selectedAssignee !== 'unassigned' &&
			!users.some((account) => account.discordId === selectedAssignee)
		) {
			error(400, 'The selected developer is not registered.');
		}
		if (selectedStatus !== 'all' && !orderStatuses.includes(selectedStatus)) {
			error(400, 'The selected order status is not valid.');
		}
	}

	const ordersUrl = new URL(`${expressApiUrl}/api/orders`);
	if (isManagement && selectedAssignee !== 'all') {
		ordersUrl.searchParams.set('assignedTo', selectedAssignee);
	}
	if (isManagement && selectedStatus !== 'all') {
		ordersUrl.searchParams.set('status', selectedStatus);
	}

	const ordersResponse = await fetch(ordersUrl, { headers });
	if (!ordersResponse.ok) {
		error(502, `Could not load orders (status ${ordersResponse.status}).`);
	}

	const { orders } = await ordersResponse.json();
	return { user, orders, users, selectedAssignee, selectedStatus };
}

/**
 * @param {import('@sveltejs/kit').RequestEvent} event
 * @param {string} path
 * @param {'POST' | 'PATCH'} method
 * @param {Record<string, string>} values
 */
async function sendOrderRequest(event, path, method, values) {
	const cookie = event.request.headers.get('cookie');
	const response = await event.fetch(`${expressApiUrl}${path}`, {
		method,
		headers: {
			...(cookie ? { cookie } : {}),
			'content-type': 'application/json'
		},
		body: JSON.stringify(values)
	});

	if (!response.ok) {
		const result = response.headers.get('content-type')?.includes('application/json')
			? await response.json()
			: null;
		return fail(response.status, {
			error: result?.error ?? `Order request failed (status ${response.status}).`,
			values
		});
	}

	return null;
}

export const actions = {
	createOrder: async (event) => {
		const formData = await event.request.formData();
		const values = /** @type {Record<string, string>} */ ({
			title: String(formData.get('title') ?? '').trim(),
			description: String(formData.get('description') ?? '').trim(),
			customerId: String(formData.get('customerId') ?? '').trim()
		});
		const totalAmount = String(formData.get('totalAmount') ?? '').trim();
		if (totalAmount) {
			values.totalAmount = totalAmount;
		}
		if (formData.has('assignedTo')) {
			values.assignedTo = String(formData.get('assignedTo') ?? '').trim();
		}

		const result = await sendOrderRequest(event, '/api/orders', 'POST', values);
		return result ?? { success: 'Order submitted.' };
	}
};
