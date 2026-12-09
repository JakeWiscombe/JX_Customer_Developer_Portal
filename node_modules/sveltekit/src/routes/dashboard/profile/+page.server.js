import { error, redirect } from '@sveltejs/kit';
import { expressApiUrl } from '../../../lib/server/api.js';

import {
    createStaffAccountAction,
    deleteStaffAccountAction,
    loadStaffAccounts,
    updateStaffAccountRolesAction
} from '../../../lib/server/staff-accounts.js';

// Load the signed-in Discord user through Express so page permissions use its server-side session.
export async function load({ fetch, request }) {
    const cookie = request.headers.get('cookie');
    const headers = cookie ? { cookie } : undefined;
    const response = await globalThis.fetch(`${expressApiUrl}/api/me`, { headers });

    if (!response.ok) {
        error(502, `Could not load the Discord session (status ${response.status})`);
    }

    const { user } = await response.json();

    // Send signed-out visitors to the Express-owned Discord login flow.
    if (!user) {
        redirect(302, '/login');
    }

    let users = [];

    // Only management receives the staff list/actions; Express checks management again on changes.
    if (user.roles?.management) {
        users = await loadStaffAccounts(globalThis.fetch, headers);
    }

    return { user, users };
}

export const actions = {
    createUser: createStaffAccountAction,
    updateUserRoles: updateStaffAccountRolesAction,
    deleteUser: deleteStaffAccountAction
};
