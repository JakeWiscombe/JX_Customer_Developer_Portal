<script>
	let { users, form } = $props();
	let editingDiscordId = $state('');

	// Stop the delete form before it reaches the profile server action when the manager cancels confirmation.
	/** @param {SubmitEvent} event @param {string} username */
	function confirmRemoval(event, username) {
		if (!window.confirm(`Remove the staff account for ${username}? Assigned staff orders will become unassigned.`)) {
			event.preventDefault();
		}
	}
</script>

<!-- Management panel: create staff profiles, inspect permissions, edit roles, or remove accounts. -->
<section class="portal-section manager-panel" aria-labelledby="staff-accounts-title">
	<div class="section-heading">
		<h2 id="staff-accounts-title">Staff accounts</h2>
		<span class="section-note">Add users and manage database permissions</span>
	</div>

	{#if form?.success}
		<p class="form-success" role="status">{form.success}</p>
	{/if}
	{#if form?.error}
		<p class="form-error" role="alert">{form.error}</p>
	{/if}

	<!-- Posts to the current page's createUser action, which forwards the new account to Express. -->
	<form class="staff-form" method="POST" action="?/createUser">
		<label>
			Discord user ID
			<input
				name="discordId"
				type="text"
				inputmode="numeric"
				minlength="17"
				maxlength="20"
				required
				value={form?.values?.discordId ?? ''}
			/>
		</label>
		<label>
			Discord username
			<input
				name="username"
				type="text"
				maxlength="64"
				required
				value={form?.values?.username ?? ''}
			/>
		</label>
		<fieldset class="role-fields">
			<legend>Permissions</legend>
			<label><input name="management" type="checkbox" /> Management</label>
			<label><input name="development" type="checkbox" /> Development</label>
			<label><input name="customerService" type="checkbox" /> Customer service</label>
		</fieldset>
		<button class="primary-button" type="submit">Add staff account</button>
	</form>

	<!-- Existing users come from the server load; each action form submits to its matching server action. -->
	<ul class="staff-account-list" aria-label="Staff accounts">
		{#each users as account (account.discordId)}
			<li>
				<div class="account-details">
					<strong>{account.username}</strong>
					<span>Discord ID: {account.discordId}</span>
				</div>
				<div class="account-roles">
					{#if account.roles.management}<span>Management</span>{/if}
					{#if account.roles.development}<span>Development</span>{/if}
					{#if account.roles.customerService}<span>Customer service</span>{/if}
				</div>
				<div class="account-actions">
					{#if editingDiscordId === account.discordId}
						<form class="role-edit-form" method="POST" action="?/updateUserRoles">
							<input type="hidden" name="discordId" value={account.discordId} />
							<fieldset class="role-fields">
								<legend>Permissions</legend>
								<label><input name="management" type="checkbox" checked={account.roles.management} /> Management</label>
								<label><input name="development" type="checkbox" checked={account.roles.development} /> Development</label>
								<label><input name="customerService" type="checkbox" checked={account.roles.customerService} /> Customer service</label>
							</fieldset>
							<button class="primary-button" type="submit">Save roles</button>
							<button class="secondary-button" type="button" onclick={() => (editingDiscordId = '')}>Cancel</button>
						</form>
					{:else}
						<button class="secondary-button" type="button" onclick={() => (editingDiscordId = account.discordId)}>
							Edit roles
						</button>
					{/if}
					<form
						class="remove-account-form"
						method="POST"
						action="?/deleteUser"
						onsubmit={(event) => confirmRemoval(event, account.username)}
					>
						<input type="hidden" name="discordId" value={account.discordId} />
						<button class="danger-button" type="submit">Remove account</button>
					</form>
				</div>
			</li>
		{/each}
	</ul>
</section>

<style>
	/* Manager panel and account-creation form layout. */
	.portal-section {
		margin-top: 24px;
	}

	.manager-panel {
		padding: 20px;
		border: 1px solid #e3e5ec;
		border-radius: 15px;
		background: #fff;
	}

	.section-heading {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: 14px;
	}

	.section-heading h2 {
		margin: 0;
		color: #16214d;
		font-size: 14px;
		font-weight: 700;
		letter-spacing: -0.3px;
	}

	.section-note {
		color: #96a0b9;
		font-size: 10px;
	}

	.staff-form {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	.staff-form > label {
		display: grid;
		gap: 6px;
		color: #596c9e;
		font-size: 12px;
		font-weight: 600;
	}

	.staff-form input[type="text"] {
		width: 100%;
		min-height: 40px;
		padding: 8px 10px;
		border: 1px solid #dfe2eb;
		border-radius: 8px;
		font: inherit;
	}

	.role-fields {
		display: flex;
		grid-column: 1 / -1;
		flex-wrap: wrap;
		gap: 12px 20px;
		margin: 0;
		padding: 12px;
		border: 1px solid #dfe2eb;
		border-radius: 8px;
		color: #596c9e;
		font-size: 12px;
	}

	.role-fields legend {
		padding: 0 5px;
		font-weight: 600;
	}

	.role-fields label {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	/* Shared visual treatment for add, edit, cancel, and remove actions. */
	.primary-button,
	.secondary-button,
	.danger-button {
		width: fit-content;
		padding: 9px 12px;
		border: 0;
		border-radius: 8px;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}

	.primary-button {
		background: #16214d;
		color: #fff;
	}

	.secondary-button {
		background: #f0f1f6;
		color: #16214d;
	}

	.danger-button {
		background: #fff0ef;
		color: #b42318;
	}

	.form-success,
	.form-error {
		margin: 0 0 12px;
		font-size: 12px;
	}

	.form-success {
		color: #087f5b;
	}

	.form-error {
		color: #b42318;
	}

	.staff-account-list {
		display: grid;
		gap: 8px;
		margin: 18px 0 0;
		padding: 0;
		list-style: none;
	}

	.staff-account-list li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px;
		border: 1px solid #e3e5ec;
		border-radius: 8px;
		color: #596c9e;
		font-size: 11px;
	}

	.account-details {
		display: grid;
		gap: 4px;
	}

	.account-details strong {
		color: #16214d;
	}

	.account-roles,
	.account-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 5px;
	}

	.account-roles span {
		padding: 4px 7px;
		border-radius: 12px;
		background: #f0f1f6;
	}

	.account-actions {
		justify-content: flex-end;
	}

	.role-edit-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.role-edit-form .role-fields {
		width: 100%;
	}

	.remove-account-form {
		margin: 0;
	}

	/* Stack account rows and form fields on narrow screens. */
	@media (max-width: 760px) {
		.staff-account-list li {
			align-items: flex-start;
			flex-direction: column;
		}

		.account-actions {
			justify-content: flex-start;
		}
	}

	@media (max-width: 620px) {
		.staff-form {
			grid-template-columns: 1fr;
		}

		.section-note {
			display: none;
		}
	}
</style>
