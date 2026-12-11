<script>
	import DashboardNavigation from '../../../lib/components/DashboardNavigation/+page.svelte';
	import StaffAccounts from '../../../lib/components/StaffAccounts.svelte';

	let { data, form } = $props();
</script>

<svelte:head>
	<meta name="description" content="Your staff profile and database-assigned permissions." />
</svelte:head>

<div class="dashboard-shell">
	<!-- Shared account navigation; the profile content sits in the adjacent main column. -->
	<DashboardNavigation />

	<main class="page-content">
		<!-- Static page heading for the account profile and database-controlled permissions. -->
		<header class="welcome-panel">
			<div class="eyebrow"><span class="sparkle">✦</span> Account</div>
			<h1>My <span>Profile</span></h1>
			<p>Your staff profile and assigned permissions.</p>
		</header>

		{#if data.user.staffProfile}
			<!-- Discord identity and staff roles come from the server-loaded Users database profile. -->
			<section class="staff-panel" aria-labelledby="staff-profile-title">
				<div class="profile-heading">
					<img src={data.user.avatarUrl} alt="" />
					<div>
						<div class="eyebrow">Staff profile</div>
						<h2 id="staff-profile-title">{data.user.staffProfile.username}</h2>
						<p>Discord ID: {data.user.staffProfile.discordId}</p>
					</div>
				</div>

				<div class="role-list" aria-label="Staff roles">
					<div><span>Management</span><strong>{data.user.staffProfile.roles.management ? 'true' : 'false'}</strong></div>
					<div><span>Development</span><strong>{data.user.staffProfile.roles.development ? 'true' : 'false'}</strong></div>
					<div><span>Customer service</span><strong>{data.user.staffProfile.roles.customerService ? 'true' : 'false'}</strong></div>
				</div>
			</section>
		{:else}
			<!-- A Discord login can exist without a matching staff record in MongoDB. -->
			<section class="no-staff-profile" aria-live="polite">
				<h2>No staff profile</h2>
				<p>This Discord account is not listed in the staff database.</p>
			</section>
		{/if}

		{#if data.user.roles?.management}
			<!-- Management-only account controls are shared with the main dashboard page. -->
			<StaffAccounts users={data.users} {form} />
		{/if}

	</main>
</div>

<style>
	/* Profile page frame, heading, and card surfaces. */
	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		font-family: "Poppins", sans-serif;
		color: #16214d;
	}

	:global(a) {
		color: inherit;
		text-decoration: none;
	}

	.dashboard-shell {
		display: flex;
		min-height: 100vh;
		background: #f0f1f6;
	}

	.page-content {
		width: 100%;
		padding: 2.5rem;
	}

	.welcome-panel,
	.staff-panel,
	.no-staff-profile {
		padding: 24px 28px;
		border: 1px solid #dfe2eb;
		border-radius: 17px;
		background: #fff;
		box-shadow: 0 2px 4px rgba(17, 29, 76, 0.025);
	}

	/* Profile identity and three database-backed permission values. */
	.welcome-panel h1 {
		margin: 10px 0 3px;
		font-size: clamp(25px, 3vw, 34px);
		font-weight: 500;
		letter-spacing: -1.5px;
	}

	.welcome-panel h1 span {
		color: #4774e5;
	}

	.welcome-panel p,
	.profile-heading p,
	.no-staff-profile p {
		margin: 0;
		color: #8290b0;
		font-size: 12px;
	}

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

	.staff-panel,
	.no-staff-profile {
		margin-top: 24px;
	}

	.profile-heading {
		display: flex;
		align-items: center;
		gap: 16px;
	}

	.profile-heading img {
		width: 64px;
		height: 64px;
		border-radius: 50%;
	}

	.profile-heading h2,
	.no-staff-profile h2 {
		margin: 5px 0;
		color: #16214d;
		font-size: 18px;
	}

	.role-list {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
		margin-top: 24px;
	}

	.role-list div {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 14px;
		border: 1px solid #e3e5ec;
		border-radius: 10px;
		color: #596c9e;
		font-size: 12px;
	}

	.role-list strong {
		color: #16214d;
	}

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
		.role-list {
			grid-template-columns: 1fr;
		}

	}
</style>
