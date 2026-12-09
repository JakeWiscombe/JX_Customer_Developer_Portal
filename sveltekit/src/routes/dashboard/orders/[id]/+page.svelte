<script>
	import DashboardNavigation from '#lib/components/DashboardNavigation/+page.svelte';

	let { data, form } = $props();
	const statuses = ['Queued', 'In Progress', 'Testing', 'Awaiting Review', 'Completed'];
	// Derive the highlighted workflow step from the status returned by the Express order API.
	const currentStatusIndex = $derived(Math.max(0, statuses.indexOf(data.order.status)));

	// Order totals are stored in pence by Express to avoid floating-point currency calculations.
	/** @param {number | null} amountMinor @param {string} currency */
	function formatCurrency(amountMinor, currency) {
		if (typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor)) {
			return 'Not set';
		}

		return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amountMinor / 100);
	}
</script>

<svelte:head>
	<title>{data.order.title} · JX Connect</title>
	<meta name="description" content="Order details and status." />
</svelte:head>

<div class="dashboard-shell">
	<!-- Shared sidebar beside the main order detail column. -->
	<DashboardNavigation />

	<main class="main-content">
		<a class="back-link" href="/dashboard/orders">‹ Back to orders</a>

		<!-- Order identity and current stage. -->
		<header class="order-header">
			<div>
				<div class="eyebrow">Order details · {data.order.reference}</div>
				<h1>{data.order.title}</h1>
			</div>
			<span class="status-badge">{data.order.status}</span>
		</header>

		{#if form?.success}
			<p class="form-success" role="status">{form.success}</p>
		{/if}
		{#if form?.error}
			<p class="form-error" role="alert">{form.error}</p>
		{/if}
		{#if data.paymentError}
			<p class="form-error" role="alert">{data.paymentError}</p>
		{/if}
		{#if data.paymentCancelled}
			<p class="payment-notice" role="status">Checkout was cancelled. No payment was recorded.</p>
		{/if}

		{#if data.canClaimOrder}
			<section class="edit-card" aria-labelledby="claim-order-title">
				<h2 id="claim-order-title">Unassigned order</h2>
				<p>Pick up this order to assign it to your developer account and begin work.</p>
				<form method="POST" action="?/claimOrder">
					<button type="submit">Pick up order</button>
				</form>
			</section>
		{/if}

		<!-- Summary tracker: amount/payment/file data and the current position in the workflow. -->
		<section class="tracker-card" aria-labelledby="order-tracker-title">
			<h2 id="order-tracker-title">Order tracker</h2>
			<div class="tracker-summary">
				<div>
					<span>Order total</span>
					<strong>{formatCurrency(data.order.amountMinor, data.order.currency)}</strong>
				</div>
				<div>
					<span>Payment</span>
					<strong class:paid={data.order.paymentStatus === 'paid'}>
						{data.order.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
					</strong>
				</div>
				<div>
					<span>Current stage</span>
					<strong>{data.order.status}</strong>
				</div>
				<div>
					<span>Files available</span>
					<strong>{data.order.fileCount}</strong>
				</div>
			</div>
			<ol class="stage-tracker" aria-label="Order progress">
				{#each statuses as status, index}
					<li class:complete={index < currentStatusIndex} class:current={index === currentStatusIndex}>
						<span class="stage-marker" aria-hidden="true">{index < currentStatusIndex ? '✓' : index + 1}</span>
						<span>{status}</span>
					</li>
				{/each}
			</ol>
		</section>

		<!-- Payment actions post to SvelteKit server actions, which request verified provider links from Express. -->
		{#if data.order.paymentStatus !== 'paid' && data.order.amountMinor !== null}
			<section class="payment-card" aria-labelledby="order-payment-title">
				<h2 id="order-payment-title">Make a payment</h2>
				<p>Pay {formatCurrency(data.order.amountMinor, data.order.currency)} securely with Stripe or PayPal.</p>
				{#if data.canCreatePaymentLink && !data.order.latestPaymentLink}
					<form method="POST" action="?/createPaymentLink" class="payment-actions">
						<button type="submit" name="provider" value="stripe">Generate Stripe payment link</button>
						<button type="submit" name="provider" value="paypal">Generate PayPal payment link</button>
					</form>
				{/if}
				{#if form?.paymentLink || data.order.latestPaymentLink}
					{@const paymentLink = form?.paymentLink ?? data.order.latestPaymentLink}
					<a class="payment-link" href={paymentLink.url} target="_blank" rel="noreferrer">
						Continue to {paymentLink.provider === 'stripe' ? 'Stripe' : 'PayPal'} checkout
					</a>
				{/if}
			</section>
		{/if}

		<!-- Customer, creator, assignee, description, and timestamps for this order. -->
		<section class="details-card" aria-labelledby="order-information-title">
			<h2 id="order-information-title">Order information</h2>
			<p class="description">{data.order.description}</p>
			<dl class="order-metadata">
				<div>
					<dt>Status</dt>
					<dd>{data.order.status}</dd>
				</div>
				<div>
					<dt>Customer Discord ID</dt>
					<dd>{data.order.customerId}</dd>
				</div>
				<div>
					<dt>Assigned to</dt>
					<dd>
						{#if data.order.assignedTo}
							{data.order.assignedToUsername} ({data.order.assignedTo})
						{:else}
							Unassigned
						{/if}
					</dd>
				</div>
				<div>
					<dt>Created by</dt>
					<dd>{data.order.createdByUsername} ({data.order.createdBy})</dd>
				</div>
				<div>
					<dt>Created</dt>
					<dd><time datetime={data.order.createdAt}>{data.order.createdAt.slice(0, 10)}</time></dd>
				</div>
				{#if data.order.updatedAt}
					<div>
						<dt>Last updated</dt>
						<dd><time datetime={data.order.updatedAt}>{data.order.updatedAt.slice(0, 10)}</time></dd>
					</div>
				{/if}
			</dl>
		</section>

		<!-- Staff can move the order through its stages; the API enforces assignment/management permissions. -->
		{#if data.canUpdateStatus}
			<section class="edit-card" aria-labelledby="update-status-title">
				<h2 id="update-status-title">Update status</h2>
				<form method="POST" action="?/updateStatus">
					<label>
						Status
						<select name="status">
							{#each statuses as status}
								<option value={status} selected={data.order.status === status}>{status}</option>
							{/each}
						</select>
					</label>
					<button type="submit">Save status</button>
				</form>
			</section>
		{/if}

		<!-- Management-only editing; total changes are blocked after payment checkout has begun. -->
		{#if data.user.roles?.management}
			<section class="edit-card" aria-labelledby="edit-order-title">
				<h2 id="edit-order-title">Edit order details</h2>
				<form class="details-form" method="POST" action="?/editDetails">
					<label>
						Order title
						<input name="title" type="text" maxlength="120" required value={form?.values?.title ?? data.order.title} />
					</label>
					<label>
						Description
						<textarea name="description" maxlength="5000" rows="4" required>{form?.values?.description ?? data.order.description}</textarea>
					</label>
					<label>
						Customer Discord ID
						<input
							name="customerId"
							type="text"
							inputmode="numeric"
							minlength="17"
							maxlength="20"
							required
							value={form?.values?.customerId ?? data.order.customerId}
						/>
					</label>
					<label>
						Assigned staff member
						<select name="assignedTo">
							<option value="">Unassigned</option>
							{#each data.users as account (account.discordId)}
								<option
									value={account.discordId}
									selected={(form?.values?.assignedTo ?? data.order.assignedTo) === account.discordId}
								>
									{account.username} ({account.discordId})
								</option>
							{/each}
						</select>
					</label>
					<label>
						Order total (GBP)
						<input
							name="totalAmount"
							type="number"
							min="0.01"
							max="999999.99"
							step="0.01"
							required
							value={form?.values?.totalAmount ?? (data.order.amountMinor === null ? '' : (data.order.amountMinor / 100).toFixed(2))}
							readonly={data.order.paymentStatus === 'paid' || Boolean(data.order.latestPaymentLink)}
						/>
					</label>
					<button type="submit">Save order details</button>
				</form>
			</section>
		{/if}
	</main>
</div>

<style>
	/* Dashboard frame, main column, and order heading. */
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
		color: #16214d;
	}

	.dashboard-shell {
		display: flex;
		min-height: 100vh;
		background: #f0f1f6;
	}

	.main-content {
		width: min(100% - 224px, 1440px);
		margin: 0 auto;
		padding: 28px 32px 24px;
	}

	.back-link {
		display: inline-block;
		margin-bottom: 18px;
		color: #596c9e;
		font-size: 12px;
		text-decoration: none;
	}

	.back-link:hover {
		color: #4774e5;
	}

	.order-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 24px 28px;
		border: 1px solid #dfe2eb;
		border-radius: 15px;
		background: #fff;
	}

	.eyebrow {
		color: #667397;
		font-size: 11px;
	}

	h1 {
		margin: 6px 0 0;
		color: #16214d;
		font-size: clamp(24px, 3vw, 34px);
		letter-spacing: -1px;
	}

	.status-badge {
		flex: 0 0 auto;
		padding: 7px 11px;
		border-radius: 15px;
		background: #edf1ff;
		color: #405da8;
		font-size: 11px;
		font-weight: 600;
	}

	/* Tracker summary, progress stages, and provider checkout actions. */
	.details-card,
	.edit-card,
	.tracker-card,
	.payment-card {
		margin-top: 20px;
		padding: 22px;
		border: 1px solid #dfe2eb;
		border-radius: 15px;
		background: #fff;
	}

	.tracker-summary {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
	}

	.tracker-summary div {
		display: grid;
		gap: 7px;
		padding: 13px;
		border-radius: 9px;
		background: #f7f8fb;
	}

	.tracker-summary span {
		color: #8290b0;
		font-size: 10px;
	}

	.tracker-summary strong {
		color: #16214d;
		font-size: 13px;
	}

	.tracker-summary strong.paid {
		color: #087f5b;
	}

	.stage-tracker {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 10px;
		margin: 24px 0 0;
		padding: 0;
		list-style: none;
	}

	.stage-tracker li {
		display: grid;
		justify-items: start;
		gap: 8px;
		color: #8290b0;
		font-size: 10px;
	}

	.stage-marker {
		display: grid;
		width: 27px;
		height: 27px;
		place-items: center;
		border: 1px solid #dfe2eb;
		border-radius: 50%;
		background: #fff;
		color: #8290b0;
		font-size: 11px;
		font-weight: 700;
	}

	.stage-tracker li.complete .stage-marker,
	.stage-tracker li.current .stage-marker {
		border-color: #4774e5;
		background: #4774e5;
		color: #fff;
	}

	.stage-tracker li.current {
		color: #16214d;
		font-weight: 700;
	}

	.payment-card p {
		margin: 0 0 16px;
		color: #596c9e;
		font-size: 12px;
	}

	.payment-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.payment-actions button,
	.payment-link {
		display: inline-flex;
		width: fit-content;
		align-items: center;
		padding: 10px 14px;
		border: 0;
		border-radius: 8px;
		background: #16214d;
		color: #fff;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}

	.payment-actions button:last-child {
		background: #4774e5;
	}

	.payment-link {
		margin-top: 14px;
		background: #087f5b;
	}

	.payment-notice {
		margin: 14px 0 0;
		color: #596c9e;
		font-size: 12px;
	}

	/* Order information and staff edit forms. */
	h2 {
		margin: 0 0 16px;
		color: #16214d;
		font-size: 15px;
	}

	.description {
		margin: 0 0 20px;
		color: #596c9e;
		font-size: 13px;
		line-height: 1.65;
		white-space: pre-wrap;
	}

	.order-metadata {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
		margin: 0;
	}

	.order-metadata div {
		display: grid;
		gap: 5px;
		padding: 12px;
		border-radius: 9px;
		background: #f7f8fb;
	}

	dt {
		color: #8290b0;
		font-size: 10px;
	}

	dd {
		margin: 0;
		color: #16214d;
		font-size: 12px;
		overflow-wrap: anywhere;
	}

	.edit-card form {
		display: grid;
		gap: 14px;
	}

	.edit-card label {
		display: grid;
		gap: 6px;
		color: #596c9e;
		font-size: 12px;
		font-weight: 600;
	}

	.edit-card input,
	.edit-card textarea,
	.edit-card select {
		width: 100%;
		padding: 10px;
		border: 1px solid #dfe2eb;
		border-radius: 8px;
		color: #16214d;
		font: inherit;
		font-size: 12px;
	}

	.edit-card textarea {
		resize: vertical;
	}

	.edit-card button {
		width: fit-content;
		padding: 10px 15px;
		border: 0;
		border-radius: 8px;
		background: #16214d;
		color: white;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}

	.form-success,
	.form-error {
		margin: 14px 0 0;
		font-size: 12px;
	}

	.form-success {
		color: #087f5b;
	}

	.form-error {
		color: #b42318;
	}

	/* Stack content and allow the five-stage tracker to scroll on narrow screens. */
	@media (max-width: 900px) {
		.dashboard-shell {
			display: block;
		}

		.main-content {
			width: 100%;
			padding: 20px;
		}
	}

	@media (max-width: 620px) {
		.main-content {
			padding: 18px 14px;
		}

		.order-header {
			align-items: flex-start;
			flex-direction: column;
			padding: 20px;
		}

		.order-metadata {
			grid-template-columns: 1fr;
		}

		.tracker-summary {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.stage-tracker {
			grid-template-columns: repeat(5, minmax(76px, 1fr));
			overflow-x: auto;
			padding-bottom: 8px;
		}
	}
</style>
