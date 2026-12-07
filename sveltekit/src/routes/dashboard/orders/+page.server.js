import { fail, redirect } from '@sveltejs/kit';

const apiBaseUrl = 'http://localhost:3000';

/** @param {Request} request @param {boolean} [contentType] */
function cookieHeaders(request, contentType = false) {
	const headers = /** @type {Record<string, string>} */ ({ cookie: request.headers.get('cookie') ?? '' });
	if (contentType) headers['content-type'] = 'application/json';
	return headers;
}

/** @param {Response} response */
async function getApiError(response) {
	if (response.headers.get('content-type')?.includes('application/json')) {
		const result = await response.json();
		return result.error || `Order request failed with status ${response.status}.`;
	}

	return (await response.text()) || `Order request failed with status ${response.status}.`;
}

export async function load({ request, fetch }) {
	const headers = cookieHeaders(request);
	const userResponse = await fetch(`${apiBaseUrl}/api/me`, { headers });

	if (!userResponse.ok) {
		throw new Error(`Could not load the Discord session (status ${userResponse.status})`);
	}

	const { user } = await userResponse.json();
	if (!user) {
		throw redirect(303, '/');
	}

	const ordersResponse = await fetch(`${apiBaseUrl}/api/orders`, { headers });
	if (ordersResponse.status === 401) {
		throw redirect(303, `${apiBaseUrl}/login`);
	}
	if (!ordersResponse.ok) {
		return {
			user,
			orders: [],
			isDeveloper: false,
			isManagement: false,
			orderLoadError: await getApiError(ordersResponse)
		};
	}

	return { user, ...(await ordersResponse.json()) };
}

export const actions = {
	create: async ({ request, fetch }) => {
		const formData = await request.formData();
		const response = await fetch(`${apiBaseUrl}/api/orders`, {
			method: 'POST',
			headers: cookieHeaders(request, true),
			body: JSON.stringify({
				title: formData.get('title'),
				description: formData.get('description'),
				price: Number(formData.get('price')),
				exclusive: formData.get('exclusive') === 'on',
				customerDiscordId: formData.get('customerDiscordId')
			})
		});

		if (!response.ok) {
			return fail(response.status, { error: await getApiError(response) });
		}

		return { success: 'Order created.' };
	},

	take: async ({ request, fetch }) => {
		const formData = await request.formData();
		const orderId = formData.get('orderId');
		if (typeof orderId !== 'string' || !/^[\da-f]{24}$/i.test(orderId)) {
			return fail(400, { error: 'Invalid order ID.' });
		}

		const response = await fetch(`${apiBaseUrl}/api/orders/${orderId}/take`, {
			method: 'POST',
			headers: cookieHeaders(request, true),
			body: '{}'
		});

		if (!response.ok) {
			return fail(response.status, { error: await getApiError(response) });
		}

		return { success: 'Order assigned to you.' };
	}
};
