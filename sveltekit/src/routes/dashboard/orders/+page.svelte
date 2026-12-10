<script>
	import DashboardNavigation from '#lib/components/DashboardNavigation/+page.svelte';

	let { data, form, order } = $props();
	const statuses = ['Queued', 'In Progress', 'Testing', 'Awaiting Review', 'Completed'];

	// Converts the API's integer pence value into a localized GBP display; null means management has not priced the order yet.
	/** @param {number | null} amountMinor @param {string} currency */
	function formatCurrency(amountMinor, currency) {
		if (typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor)) {
			return 'Not set';
		}

		return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amountMinor / 100);
	}
</script>

<svelte:head>
	<title>My Orders · JX Connect</title>
	<meta name="description" content="Create and manage customer orders in the JX Connect portal." />
</svelte:head>

<div class="dashboard-shell">
    <DashboardNavigation />
    <div class="page-content">
        <!-- Personalized summary from the authenticated user returned by the page server load. -->
		<header class="welcome-panel">
			<div class="eyebrow">
				<span class="sparkle">✦</span>
				{data.user.roles?.management ? 'Order management' : data.user.roles?.development ? 'Developer workspace' : 'Your orders'}
			</div>
            <h1>Good morning, <span>{data.user.username}</span></h1>
			<p>
				{#if data.user.roles?.management}
					Create and manage customer orders, assignments, and progress.
				{:else if data.user.roles?.development}
					Create customer orders and manage the work assigned to you.
				{:else}
					View orders linked to your customer account.
				{/if}
			</p>
		</header>

		{#if data.user.roles?.management || data.user.roles?.development}
			<section class="order-create-panel" aria-labelledby="create-order-title">
				<div class="section-heading">
					<div>
						<h2 id="create-order-title">Create an order</h2>
						<p class="panel-description">
							{#if data.user.roles?.management}
								Create a customer order and optionally set its price and developer.
							{:else}
								New orders will be assigned to your developer account.
							{/if}
						</p>
					</div>
				</div>

				{#if form?.success}
					<p class="form-success" role="status">{form.success}</p>
				{/if}
				{#if form?.error}
					<p class="form-error" role="alert">{form.error}</p>
				{/if}

				<form class="order-form" method="POST" action="?/createOrder">
					<label>
						Order title
						<input
							name="title"
							type="text"
							maxlength="120"
							required
							value={form?.values?.title ?? ''}
						/>
					</label>

					<label class="wide-field">
						Description
						<textarea
							name="description"
							maxlength="5000"
							rows="4"
							required
						>{form?.values?.description ?? ''}</textarea>
					</label>

					<label>
						Customer Discord ID
						<input
							name="customerId"
							type="text"
							inputmode="numeric"
							pattern={'[0-9]{17,20}'}
							minlength="17"
							maxlength="20"
							required
							value={form?.values?.customerId ?? ''}
						/>
					</label>

					{#if data.user.roles?.management}
						<label>
							Order total (GBP, optional)
							<input
								name="totalAmount"
								type="number"
								min="0.01"
								max="999999.99"
								step="0.01"
								value={form?.values?.totalAmount ?? ''}
							/>
						</label>

						<label>
							Assign developer (optional)
							<select name="assignedTo">
								<option value="">Leave unassigned</option>
								{#each data.users as account (account.discordId)}
									<option
										value={account.discordId}
										selected={form?.values?.assignedTo === account.discordId}
									>
										{account.username} ({account.discordId})
									</option>
								{/each}
							</select>
						</label>
					{/if}

					<button class="create-order-button" type="submit">Create order</button>
				</form>
			</section>
		{/if}

        <!-- Filters submit query parameters to the page load function; each result links to its detail page. -->
		<section class="orders-section" aria-labelledby="orders-list-title">
			<div class="section-heading">
				<h2 id="orders-list-title">{data.user.roles?.management ? 'All orders' : data.user.roles?.development ? 'Developer queue' : 'Your orders'}</h2>
				<span class="section-note">{data.orders.length} total</span>
			</div>

			{#if data.user.roles?.management}
				<form class="order-filter" method="GET">

                    <div class="filter-group">
                        <label for="assigned-order-filter">Assigned to</label>
                        <select id="assigned-order-filter" name="assignedTo">
                            <option value="all" selected={data.selectedAssignee === 'all'}>All orders</option>
                            <option value="unassigned" selected={data.selectedAssignee === 'unassigned'}>Unassigned</option>
                            {#each data.users as account (account.discordId)}
                                <option
                                    value={account.discordId}
                                    selected={data.selectedAssignee === account.discordId}
                                >
                                    {account.username} ({account.discordId})
                                </option>
                            {/each}
                        </select>
                    </div>

                    <div class="filter-group">
                        <label for="order-status-filter">Order status</label>
                        <select id="order-status-filter" name="status">
                            <option value="all" selected={data.selectedStatus === 'all'}>All statuses</option>
                            {#each statuses as status}
                                <option value={status} selected={data.selectedStatus === status}>{status}</option>
                            {/each}
                        </select>
                    </div>
					
					<div class="filter-group">
					    <button type="submit">Filter</button>
                    </div>
				</form>
			{/if}

			{#if data.orders.length === 0}
				<div class="empty-state">
					{data.user.roles?.management
						? 'No orders match this filter.'
						: data.user.roles?.development
							? 'No unassigned orders or orders assigned to you are available.'
							: 'No orders are linked to your customer Discord ID yet.'}
				</div>
			{:else}
				<div class="order-list">
					{#each data.orders as order (order.id)}
						<a
							class="order-card"
							href={`/dashboard/orders/${order.id}`}
						>
							<div class="order-heading">
								<div class="order-title">
									<strong class="order-reference">{order.reference} - {order.title}</strong>
									<span class="status-badge">{order.status}</span>
									<span class="status-badge">{order.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}</span>
								</div>
								<time datetime={order.createdAt}>{order.createdAt.slice(0, 10)}</time>
							</div>
							<div class="order-summary">
								<span>{formatCurrency(order.amountMinor, order.currency)}</span>
							</div>
							<p class="order-description">{order.description}</p>
							<div class="order-people">
								<span>Customer: {order.customerId}</span>
								<span>Created by: {order.createdByUsername} ({order.createdBy})</span>
								{#if order.assignedTo}
									<span>Assigned to: {order.assignedToUsername} ({order.assignedTo})</span>
								{:else}
									<span>Unassigned</span>
								{/if}
							</div>
						</a>
					{/each}
				</div>
			{/if}
		</section>


    </div>
</div>

<style>
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		font-family: "Poppins", sans-serif;
		color: #16214d;
		background: #f0f1f6;
	}

	:global(a) {
		text-decoration: none;
 	}

	.dashboard-shell {
		display: flex;
		min-height: 100vh;
		background: #f0f1f6;
	}

	.page-content {
		flex: 1;
		min-width: 0;
		max-width: 1440px;
		margin: 0 auto;
		padding: 28px 32px 24px;
	}

	.order-card,
	.empty-state {
		border: 1px solid #dfe2eb;
		border-radius: 17px;
		background: #fff;
		box-shadow: 0 2px 4px rgba(17, 29, 76, 0.025);
	}

	.welcome-panel {
		min-height: 144px;
		padding: 25px;
		border: 1px solid #dfe2eb;
		border-radius: 17px;
		background: linear-gradient(115deg, #fff 0%, #f5f6fa 100%);
		box-shadow: 0 2px 4px rgba(17, 29, 76, 0.025);
	}

	/* Section headings, permission summary, and shortcut card grid. */
	.eyebrow {
		display: flex;
		width: fit-content;
		align-items: center;
		gap: 7px;
		padding: 5px 10px;
		border: 1px solid #d8dce8;
		border-radius: 20px;
		background: #f5f6fa;
		color: #667397;
		font-size: 10px;
	}

	.sparkle {
		color: #5977c7;
		font-size: 13px;
	}

	h1 {
		margin: 10px 0 3px;
		color: var(--primary-color);
		font-size: clamp(25px, 3vw, 34px);
		font-weight: 500;
		letter-spacing: -1.5px;
	}

	h1 span {
		color: #4774e5;
	}

	.welcome-panel p {
		margin: 0;
		color: #8290b0;
		font-size: 12px;
	}

	.order-create-panel {
		padding: 22px;
		border: 1px solid #dfe2eb;
		border-radius: 17px;
		background: #fff;
		box-shadow: 0 2px 4px rgba(17, 29, 76, 0.025);
	}

	.section-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 15px;
		margin-bottom: 18px;
	}

	.section-heading h2 {
		margin: 0;
		color: #16214d;
		font-size: 17px;
		font-weight: 600;
		letter-spacing: -0.3px;
	}

	.panel-description {
		margin: 5px 0 0;
		color: #8290b0;
		font-size: 11px;
		line-height: 1.5;
	}

	.section-note {
		flex: 0 0 auto;
		color: #96a0b9;
		font-size: 11px;
	}

	.order-form {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	.order-form > label {
		display: grid;
		gap: 6px;
		color: #596c9e;
		font-size: 12px;
		font-weight: 600;
	}

	.order-form .wide-field {
		grid-column: 1 / -1;
	}

	.order-form input,
	.order-form textarea,
	.order-form select {
		width: 100%;
		min-height: 42px;
		padding: 9px 11px;
		border: 1px solid #dfe2eb;
		border-radius: 8px;
		background: #fff;
		color: #16214d;
		font-size: 12px;
		font-weight: 400;
	}

	.order-form textarea {
		min-height: 100px;
		resize: vertical;
	}

	.order-form input:focus-visible,
	.order-form textarea:focus-visible,
	.order-form select:focus-visible {
		outline: 3px solid rgba(71, 116, 229, 0.25);
		border-color: #7894df;
	}

	.create-order-button {
		width: fit-content;
		align-self: flex-end;
		min-height: 42px;
		padding: 10px 25px;
		border: 0;
		border-radius: 8px;
		background: #16214d;
		color: #fff;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.18s, transform 0.18s;
	}

	.create-order-button:hover {
		transform: translateY(-1px);
		background: #263d82;
	}

	.create-order-button:focus-visible {
		outline: 3px solid rgba(71, 116, 229, 0.35);
		outline-offset: 3px;
	}

	.form-success,
	.form-error {
		margin: 0 0 14px;
		font-size: 12px;
	}

	.form-success {
		color: #087f5b;
	}

	.form-error {
		color: #b42318;
	}

	.order-filter {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 14px;
		margin: 25px 0;
		border-radius: 12px;
		color: #16214d;
		font-size: 12px;
		font-weight: 600;
	}

	.filter-group {
		display: flex;
		min-width: 180px;
		flex: 1 1 220px;
		flex-direction: column;
		gap: 5px;
	}

	.filter-group:last-child {
		min-width: 0;
		flex: 0 0 auto;
	}

	.order-filter select {
		width: 100%;
		min-height: 40px;
		padding: 8px 10px;
		border: 1px solid #dfe2eb;
		border-radius: 8px;
		background: #fff;
		color: #16214d;
		font-weight: 400;
	}

	.order-filter select:focus-visible,
	.order-filter button:focus-visible,
	.order-card:focus-visible {
		outline: 3px solid rgba(71, 116, 229, 0.35);
		outline-offset: 3px;
	}

	.order-filter button {
		min-height: 40px;
		padding: 10px 20px;
		border: 0;
		border-radius: 8px;
		background: #16214d;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.18s, transform 0.18s;
	}

	.order-filter button:hover {
		background: #263d82;
		transform: translateY(-1px);
	}

	.order-list {
		display: grid;
		gap: 12px;
	}

	.order-card {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 13px;
		padding: 25px;
		background: linear-gradient(115deg, #fff 0%, #fbfcff 100%);
		transition: border-color 0.18s, box-shadow 0.18s, transform 0.18s;
	}

	.order-card:hover {
		transform: translateY(-2px);
		border-color: #cbd5f0;
		box-shadow: 0 8px 22px rgba(17, 29, 76, 0.08);
	}

	.order-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 14px;
	}

	.order-title {
		display: flex;
		min-width: 0;
		align-items: center;
		flex-wrap: wrap;
		gap: 9px;
	}

	.order-reference {
		overflow-wrap: anywhere;
		color: #16214d;
		font-size: 14px;
		font-weight: 600;
	}

	.status-badge {
		flex: 0 0 auto;
		padding: 5px 9px;
		border: 1px solid #e1e6f4;
		border-radius: 999px;
		background: #f0f1f6;
		color: #596c9e;
		font-size: 10px;
		font-weight: 600;
		white-space: nowrap;
	}

	.order-heading time {
		flex: 0 0 auto;
		padding-top: 4px;
		color: #96a0b9;
		font-size: 11px;
	}

	.order-summary {
		margin: 0;
	}

	.order-summary span {
		display: inline-flex;
		align-items: center;
		padding: 6px 10px;
		border-radius: 8px;
		background: #f1f4fc;
		color: #35559f;
		font-size: 12px;
		font-weight: 600;
	}

	.order-description {
		display: -webkit-box;
		overflow: hidden;
		margin: 0;
		color: #596780;
		font-size: 12px;
		line-height: 1.6;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
	}

	.order-people {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
		gap: 8px;
		padding-top: 12px;
		border-top: 1px solid #edf0f5;
	}

	.order-people span {
		overflow-wrap: anywhere;
		color: #8290b0;
		font-size: 10px;
		line-height: 1.5;
	}

	.empty-state {
		padding: 32px 20px;
		border-style: dashed;
		background: #fbfcff;
		color: #8290b0;
		font-size: 13px;
		text-align: center;
	}

	@media (max-width: 900px) {
		.dashboard-shell {
			display: block;
		}

		.page-content {
			width: 100%;
			padding: 22px;
		}

		.order-filter {
			gap: 12px;
		}

		.filter-group {
			min-width: 150px;
			flex-basis: calc(50% - 6px);
		}
	}

	@media (max-width: 620px) {

		.order-filter {
			align-items: stretch;
			flex-direction: column;
			gap: 12px;
		}

		.filter-group,
		.filter-group:last-child,
		.order-filter select {
			width: 100%;
			min-width: 0;
		}

		.order-form {
			grid-template-columns: 1fr;
		}

		.order-form .wide-field {
			grid-column: auto;
		}

		.create-order-button {
			width: 100%;
		}

		.order-heading {
			align-items: flex-start;
			flex-direction: column;
			gap: 8px;
		}

		.order-card {
			padding: 15px;
		}

		.order-people {
			grid-template-columns: 1fr;
		}

		.order-create-panel,
		.orders-section {
			margin-top: 16px;
			padding: 16px;
		}

		.section-heading {
			flex-direction: row;
			gap: 6px;
		}

		.welcome-panel {
			min-height: 132px;
			padding: 20px;
		}
	}
</style>