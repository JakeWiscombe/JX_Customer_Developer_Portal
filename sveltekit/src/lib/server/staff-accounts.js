import { error, fail } from '@sveltejs/kit';

const expressApiUrl = (process.env.EXPRESS_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

// Retrieve the staff directory from Express; Express checks management permission and reads MongoDB.
/**
 * @param {typeof fetch} fetchApi
 * @param {HeadersInit | undefined} headers
 */
export async function loadStaffAccounts(fetchApi, headers) {
	const response = await fetchApi(`${expressApiUrl}/api/users`, { headers });

	if (!response.ok) {
		error(502, `Could not load staff accounts (status ${response.status})`);
	}

	const { users } = await response.json();
	return users;
}

/** @param {import('@sveltejs/kit').RequestEvent} event */
export async function createStaffAccountAction({ fetch, request }) {
	const formData = await request.formData();
	const values = {
		discordId: String(formData.get('discordId') ?? '').trim(),
		username: String(formData.get('username') ?? '').trim()
	};
	// HTML checkboxes are only present when checked, so convert their presence to API booleans.
	const cookie = request.headers.get('cookie');
	const response = await fetch(`${expressApiUrl}/api/users`, {
		method: 'POST',
		headers: {
			...(cookie ? { cookie } : {}),
			'content-type': 'application/json'
		},
		body: JSON.stringify({
			...values,
			roles: {
				management: formData.get('management') === 'on',
				development: formData.get('development') === 'on',
				customerService: formData.get('customerService') === 'on'
			}
		})
	});

	if (!response.ok) {
		const result = response.headers.get('content-type')?.includes('application/json')
			? await response.json()
			: null;

		return fail(response.status, {
			error: result?.error ?? `Could not create the staff account (status ${response.status}).`,
			values
		});
	}

	return { success: 'Staff account added.' };
}

// Shared proxy for role edits and account deletion; carries the session cookie to Express
// and returns its validation/permission errors to the SvelteKit form.
/**
 * @param {import('@sveltejs/kit').RequestEvent} event
 * @param {string} discordId
 * @param {'PATCH' | 'DELETE'} method
 * @param {Record<string, unknown> | undefined} body
 * @param {string} successMessage
 */
async function submitStaffAccountChange(event, discordId, method, body, successMessage) {
	const cookie = event.request.headers.get('cookie');
	const response = await event.fetch(`${expressApiUrl}/api/users/${encodeURIComponent(discordId)}`, {
		method,
		headers: {
			...(cookie ? { cookie } : {}),
			...(body ? { 'content-type': 'application/json' } : {})
		},
		...(body ? { body: JSON.stringify(body) } : {})
	});

	if (!response.ok) {
		const result = response.headers.get('content-type')?.includes('application/json')
			? await response.json()
			: null;

		return fail(response.status, {
			error: result?.error ?? `Could not update the staff account (status ${response.status}).`
		});
	}

	return { success: successMessage };
}

/** @param {import('@sveltejs/kit').RequestEvent} event */
export async function updateStaffAccountRolesAction(event) {
	const formData = await event.request.formData();
	const values = {
		discordId: String(formData.get('discordId') ?? '').trim(),
		roles: {
			management: formData.get('management') === 'on',
			development: formData.get('development') === 'on',
			customerService: formData.get('customerService') === 'on'
		}
	};

	return submitStaffAccountChange(
		event,
		values.discordId,
		'PATCH',
		{ roles: values.roles },
		'Account roles updated.'
	);
}

/** @param {import('@sveltejs/kit').RequestEvent} event */
export async function deleteStaffAccountAction(event) {
	const formData = await event.request.formData();
	const values = { discordId: String(formData.get('discordId') ?? '').trim() };

	return submitStaffAccountChange(
		event,
		values.discordId,
		'DELETE',
		undefined,
		'Account removed. Any staff orders assigned to them are now unassigned.'
	);
}
