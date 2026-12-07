<script>
	import { enhance } from '$app/forms';
	import DashboardNavigation from '#lib/components/DashboardNavigation/+page.svelte';
	import '../../global.css';

	let { data, form } = $props();

	/** @param {number} price */
	const formatPrice = (price) =>
		new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(price);
</script>

<div class="dashboard-shell">
	<DashboardNavigation />
	<main class="page-content">
		<header class="welcome-panel">
			<div class="eyebrow"><span class="sparkle">✦</span> MY ACCOUNT</div>
			<h1>My Orders</h1>
			<p>Welcome, {data.user.username}. View your orders or submit a new request.</p>
		</header>

		<section class="order-panel" aria-labelledby="create-order-heading">
			<div class="section-heading">
				<div>
					<h2 id="create-order-heading">Create an order</h2>
					<p>Tell us what you need and we’ll add it to your order list.</p>
				</div>
			</div>

			{#if form?.error}
				<p class="notice error" role="alert">{form.error}</p>
			{/if}
			{#if form?.success}
				<p class="notice success" role="status">{form.success}</p>
			{/if}

			<form method="POST" action="?/create" use:enhance class="order-form">
				<label>
					<span>Title</span>
					<input name="title" type="text" maxlength="120" required />
				</label>

				<label>
					<span>Description</span>
					<textarea name="description" rows="4" maxlength="5000" required></textarea>
				</label>

				<div class="form-row">
					<label>
						<span>Price (GBP)</span>
						<input name="price" type="number" min="0" step="0.01" required />
					</label>

					<label class="checkbox-label">
						<input name="exclusive" type="checkbox" />
						<span>Exclusive order</span>
					</label>
				</div>

				{#if data.isManagement}
					<label>
						<span>Customer Discord ID (optional)</span>
						<input
							name="customerDiscordId"
							type="text"
							inputmode="numeric"
							minlength="17"
							maxlength="20"
						/>
						<small>Leave blank to associate the order with your account.</small>
					</label>
				{/if}

				<button class="primary-button" type="submit">Create order</button>
			</form>
		</section>

		<section class="orders-section" aria-labelledby="orders-heading">
			<div class="section-heading">
				<div>
					<h2 id="orders-heading">
						{#if data.isManagement}
							All orders
						{:else if data.isDeveloper}
							Available and assigned to you
						{:else}
							Your orders
						{/if}
					</h2>
					<p>
						{#if data.isDeveloper}
							Available orders can be taken by a developer.
						{:else}
							Orders you created or are listed as a customer for appear here.
						{/if}
					</p>
				</div>
				<span class="order-count">{data.orders.length} {data.orders.length === 1 ? 'order' : 'orders'}</span>
			</div>

			{#if data.orderLoadError}
				<p class="notice error" role="alert">{data.orderLoadError}</p>
			{:else if data.orders.length === 0}
				<div class="empty-state">No orders to show yet.</div>
			{:else}
				<div class="order-list">
					{#each data.orders as order (order.id)}
						<article class="order-card">
							<div class="order-card-heading">
								<div>
									<h3>{order.title}</h3>
									<p class="order-date">Created {new Date(order.createdAt).toLocaleString('en-GB')}</p>
								</div>
								<span class="status">{order.status.replaceAll('_', ' ')}</span>
							</div>

							<p class="description">{order.description}</p>

							<div class="order-details">
								<span><strong>Price:</strong> {formatPrice(order.price)}</span>
								<span><strong>Type:</strong> {order.exclusive ? 'Exclusive' : 'Non-exclusive'}</span>
								<span><strong>Developer:</strong> {order.developerDiscordId || 'Unassigned'}</span>
							</div>

							{#if data.isDeveloper && !order.developerDiscordId}
								<form method="POST" action="?/take" use:enhance>
									<input type="hidden" name="orderId" value={order.id} />
									<button class="primary-button" type="submit">Take this order</button>
								</form>
							{/if}
						</article>
					{/each}
				</div>
			{/if}
		</section>
	</main>
</div>

<style>
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		color: var(--primary-color);
		font-family: 'Poppins', sans-serif;
	}

	.dashboard-shell {
		display: flex;
		min-height: 100vh;
		background: #f0f1f6;
	}

	.page-content {
		display: flex;
		width: min(100% - 350px, 1440px);
		margin: 0 auto;
		padding: 28px 32px 40px;
		flex-direction: column;
		gap: 24px;
	}

	.welcome-panel,
	.order-panel,
	.orders-section {
		padding: 25px;
		border: 1px solid #dfe2eb;
		border-radius: 17px;
		background: #fff;
		box-shadow: 0 2px 4px rgb(17 29 76 / 2.5%);
	}

	.welcome-panel {
		background: linear-gradient(115deg, #fff 0%, #f5f6fa 100%);
	}

	.eyebrow {
		color: #667397;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.08em;
	}

	.sparkle {
		color: #5977c7;
	}

	h1 {
		margin: 10px 0 3px;
		font-size: clamp(25px, 3vw, 34px);
		letter-spacing: -1px;
	}

	.welcome-panel p,
	.section-heading p {
		margin: 0;
		color: #8290b0;
		font-size: 13px;
	}

	.section-heading,
	.order-card-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
	}

	h2 {
		margin: 0 0 5px;
		font-size: 19px;
	}

	.order-form {
		display: grid;
		gap: 16px;
		margin-top: 22px;
	}

	.order-form label {
		display: grid;
		gap: 7px;
		color: #334064;
		font-size: 13px;
		font-weight: 600;
	}

	input,
	textarea {
		width: 100%;
		padding: 11px 12px;
		border: 1px solid #d8dce8;
		border-radius: 8px;
		background: #fff;
		color: #16214d;
		font: inherit;
		font-weight: 400;
	}

	textarea {
		resize: vertical;
	}

	.form-row {
		display: grid;
		grid-template-columns: minmax(160px, 1fr) minmax(180px, 1fr);
		align-items: end;
		gap: 20px;
	}

	.order-form .checkbox-label {
		display: flex;
		align-items: center;
		gap: 9px;
		padding-bottom: 12px;
	}

	.checkbox-label input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: #4774e5;
	}

	small {
		color: #8290b0;
		font-weight: 400;
	}

	.primary-button {
		width: fit-content;
		padding: 10px 16px;
		border: 0;
		border-radius: 8px;
		background: #4774e5;
		color: #fff;
		font: inherit;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.primary-button:hover {
		background: #355fca;
	}

	.notice {
		margin: 16px 0 0;
		padding: 11px 13px;
		border-radius: 8px;
		font-size: 13px;
	}

	.notice.error {
		background: #fff0ef;
		color: #a4352c;
	}

	.notice.success {
		background: #eef9f1;
		color: #286c3b;
	}

	.orders-section {
		min-width: 0;
	}

	.order-count {
		flex-shrink: 0;
		color: #667397;
		font-size: 12px;
	}

	.empty-state {
		margin-top: 20px;
		padding: 28px;
		border: 1px dashed #d8dce8;
		border-radius: 10px;
		color: #8290b0;
		text-align: center;
	}

	.order-list {
		display: grid;
		gap: 14px;
		margin-top: 20px;
	}

	.order-card {
		display: grid;
		gap: 14px;
		padding: 18px;
		border: 1px solid #e3e6ee;
		border-radius: 12px;
	}

	h3 {
		margin: 0 0 4px;
		font-size: 16px;
	}

	.order-date {
		margin: 0;
		color: #8290b0;
		font-size: 11px;
	}

	.status {
		padding: 5px 9px;
		border-radius: 20px;
		background: #edf2ff;
		color: #355fca;
		font-size: 11px;
		text-transform: capitalize;
	}

	.description {
		margin: 0;
		color: #515c78;
		font-size: 13px;
		white-space: pre-wrap;
	}

	.order-details {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		color: #667397;
		font-size: 12px;
	}

	.order-details strong {
		color: #334064;
	}

	@media (max-width: 900px) {
		.dashboard-shell {
			display: block;
		}

		.page-content {
			width: 100%;
			padding: 22px;
		}
	}

	@media (max-width: 620px) {
		.page-content {
			padding: 16px 14px;
		}

		.welcome-panel,
		.order-panel,
		.orders-section {
			padding: 18px;
		}

		.form-row {
			grid-template-columns: 1fr;
		}

		.order-card-heading {
			flex-direction: column;
		}
	}
</style>
