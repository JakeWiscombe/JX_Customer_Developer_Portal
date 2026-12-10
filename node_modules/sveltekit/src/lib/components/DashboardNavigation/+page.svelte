<script>
	import { page } from '$app/state';
	import '../../../routes/global.css';
	import favicon from '#lib/assets/favicon.png';

	let menuOpen = $state(false);


	// Destroy the authenticated session through Express, then return to the public site.
	async function logout() {
		try {
			const response = await fetch('/logout', {
				method: 'POST',
				credentials: 'include'
			});

			if (!response.ok) {
				throw new Error(`Express logout failed with status ${response.status}`);
			}

			window.location.assign('/');
		} catch (error) {
			console.error('Could not log out of Discord.', error);
			alert('Could not log out. Please try again.');
		}
	}
</script>

<svelte:head>
	<title>JX Modifications - Customer & Developer Portal</title>
	<link rel="icon" href={favicon}/>

	<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.3.1/css/all.min.css" crossorigin="anonymous"/>
	
	<link href="https://fonts.googleapis.com/css2?family=League+Spartan:wght@100..900&display=swap" rel="stylesheet">

	<link href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,100;1,200;1,300;1,400;1,500;1,600;1,700;1,800;1,900&display=swap" rel="stylesheet">
</svelte:head>

<!-- Sidebar branding and responsive account navigation shared by dashboard routes. -->
<aside class="sidebar" class:menu-open={menuOpen}>
	<div class="branding">
		<img src={favicon} alt="JX Logo" width="42" height="42" />
		<div>
			<span class="logo-text">JX Modifications</span>
			<span class="label">Customer & Developer Portal</span>
		</div>
	</div>

	<!-- On mobile this button toggles the navigation links and exposes its state to assistive technology. -->
	<button
		class="menu-toggle"
		type="button"
		aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
		aria-expanded={menuOpen}
		aria-controls="primary-navigation"
		onclick={() => (menuOpen = !menuOpen)}
	>
		<i class={menuOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-bars'} aria-hidden="true"></i>
	</button>

	<div class="nav-section-label">MY ACCOUNT</div>
	<nav id="primary-navigation" class="navigation-links" aria-label="Main navigation">
		<a class="nav-link" class:active={page.url.pathname === '/dashboard'} href="/dashboard" onclick={() => (menuOpen = false)}><i class="fa-solid fa-house"></i> Dashboard</a>
		<a class="nav-link" class:active={page.url.pathname === '/dashboard/orders'} href="/dashboard/orders" onclick={() => (menuOpen = false)}><i class="fa-solid fa-layer-group"></i> My Orders</a>
		<a class="nav-link" href="/dashboard" onclick={() => (menuOpen = false)}><i class="fa-solid fa-hourglass-half"></i> Pre-orders</a>
		<a class="nav-link" href="/dashboard" onclick={() => (menuOpen = false)}><i class="fa-solid fa-chart-column"></i> My Stats</a>
		<a class="nav-link" class:active={page.url.pathname === '/dashboard/profile'} href="/dashboard/profile" onclick={() => (menuOpen = false)}><i class="fa-solid fa-circle-user"></i> My Profile</a>

		<div class="nav-buttons">
			<button type="button" onclick={logout}>
				<i class="fa-solid fa-arrow-up-right-from-square"></i>
				<span>Logout of Discord</span>
			</button>

			<a class="nav-link" href="../" onclick={() => (menuOpen = false)}><i class="fa-solid fa-arrow-left"></i> Back to Page</a>
		</div>
	</nav>

	<div class="sidebar-bottom">
		<button type="button" onclick={logout}>
			<i class="fa-solid fa-arrow-up-right-from-square"></i>
			<span>Logout of Discord</span>
		</button>

		<a class="nav-link" href="../" onclick={() => (menuOpen = false)}><i class="fa-solid fa-arrow-left"></i> Back to Page</a>

	</div>
</aside>

<style>
	/* Sidebar theme tokens and desktop fixed-height navigation layout. */
	:root {
		--background-color: #2b2d31;
		--text-color: #f2f3f5;
		--primary-color: #16214d;
		--primary-hover-color: #cfcfcf;
		--secondary-color: #4e5058;
		--secondary-hover-color: #3a3b40;
	}

	:global(a) {
		text-decoration: none;
 	}

	.menu-toggle {
		display: none;
	}

	.nav-buttons {
		display: none;
	}

	.sidebar {
		position: sticky;
		top: 0;
		display: flex;
		font-family: "Poppins", sans-serif;
		min-width: 350px;
		height: 100vh;
		min-height: 100vh;
		flex-shrink: 0;
		align-self: flex-start;
		flex-direction: column;
		background: var(--primary-color);
		color: var(--text-color);
		padding: 20px 25px;
	}

	.nav-section-label {
		margin: 25px 8px 15px;
		color: var(--text-color);
		font-size: 9px;
		font-weight: 700;
		letter-spacing: 0.1em;
	}

	.navigation-links {
		display: grid;
		gap: 10px;
	}

	i,
	.sidebar-bottom button i {
		font-size: 20px;
	}

	a,
	.sidebar-bottom button {
		display: flex;
		min-height: 39px;
		align-items: center;
		gap: 12px;
		padding: 0 12px;
		border-radius: 9px;
		color: var(--text-color);
		font-size: 12px;
		transition: background 0.18s, color 0.18s;
	}

	.sidebar-bottom button {
		width: 100%;
		border: 0;
		background: transparent;
		font: inherit;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}

	a:hover,
	.sidebar-bottom button:hover {
		background: rgba(255, 255, 255, 0.08);
		color: var(--text-color);
	}

	a.active {
		background: rgba(255, 255, 255, 0.1);
		color: var(--text-color);
		box-shadow: 0 5px 14px rgba(8, 21, 65, 0.18);
	}

	.sidebar-bottom {
		display: grid;
		gap: 4px;
		margin-top: auto;
		padding: 12px 8px 18px;
		border-top: 1px solid rgba(255, 255, 255, 0.1);
	}

	/* At tablet/mobile widths, change the sidebar into a sticky expandable top navigation. */
	@media (max-width: 900px) {
		.sidebar {
			position: sticky;
			top: 0;
			z-index: 10;
			display: flex;
			width: 100%;
			min-width: 0;
			height: auto;
			min-height: 0;
			flex-direction: row;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: 16px;
			padding: 20px 25px;
		}

		.menu-toggle {
			display: grid;
			width: 44px;
			height: 44px;
			place-items: center;
			border: 1px solid rgba(255, 255, 255, 0.28);
			border-radius: 8px;
			background: transparent;
			color: var(--text-color);
			cursor: pointer;
		}

		.menu-toggle i {
			font-size: 24px;
		}

		.menu-toggle:focus-visible {
			outline: 3px solid var(--primary-hover-color);
			outline-offset: 3px;
		}

		.nav-section-label,
		.sidebar-bottom {
			display: none;
		}

		.branding {
			flex: 0 0 auto;
		}

		.navigation-links {
			display: none;
			flex: 0 0 100%;
			align-items: stretch;
			flex-direction: column;
			gap: 10px;
			padding: 20px 0 4px;
			border-top: 1px solid rgba(255, 255, 255, 0.28);
		}

		.sidebar.menu-open .navigation-links {
			display: flex;
			margin-top: 4px;
		}

		a {
			min-height: 36px;
			flex: 0 0 auto;
		}
	}

	.branding {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.branding .logo-text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		color: var(--text-color);
	}

	.label {
		color: #b5bac1;
		font-size: 13px;
	}
</style>
