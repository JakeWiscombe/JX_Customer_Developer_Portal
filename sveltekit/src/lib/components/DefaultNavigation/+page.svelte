<script>
	import favicon from '#lib/assets/favicon.png';
	import { onMount } from 'svelte';

	let user = $state(null);
	let menuOpen = $state(false);

	// Ask Express for the current Discord session on mount so the login/dashboard link matches auth state.
	onMount(async () => {
		try {
			const response = await fetch('http://localhost:3000/api/me', {
				credentials: 'include'
			});

			if (!response.ok) {
				throw new Error(`Could not load the Discord session (status ${response.status})`);
			}

			const result = await response.json();
			user = result.user;
		} catch (error) {
			console.error('Could not load the Express Discord session.', error);
		}
	});

	// Express clears its server-side session; navigating home refreshes the public navigation state.
	async function logout() {
		try {
			const response = await fetch('http://localhost:3000/logout', {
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

<!-- Public-site navigation, with login destination and menu visibility driven by session state. -->
<nav class="navigation" class:menu-open={menuOpen}>
	<div class="branding">
		<img src={favicon} alt="JX Logo" width="42" height="42" />
		<div>
			<span class="logo-text">JX Modifications</span>
			<span class="label">Customer & Developer Portal</span>
		</div>
	</div>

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

	<div id="primary-navigation" class="navigation-content" class:open={menuOpen}>
		<div class="navigation-links">
			<a href="/" onclick={() => (menuOpen = false)}>Home</a>
			<a href="/knowledge" onclick={() => (menuOpen = false)}>Knowledge Base</a>
			<a href="/careers" onclick={() => (menuOpen = false)}>Careers</a>
			<a href={user ? '/dashboard' : 'http://localhost:3000/login'} onclick={() => (menuOpen = false)}>Customer Portal</a>
			<a href="https://discord.gg/abYTDp3pHZ" target="_blank" rel="noreferrer" onclick={() => (menuOpen = false)}>Our Discord</a>
		</div>

		<div class="login-logout">
			<a class="nav-button" href={user ? '/dashboard' : 'http://localhost:3000/login'} onclick={() => (menuOpen = false)}>
				<i class={user ? 'fa-solid fa-arrow-up-right-from-square' : 'fa-brands fa-discord'}></i>
				{user ? 'Go to Dashboard' : 'Login with Discord'}
			</a>
		</div>
	</div>
</nav>

<style>
	/* Sticky desktop navigation and brand layout. */
	.navigation {
		font-family: "Poppins", sans-serif;
	}

	:root {
		--background-color: #2b2d31;
		--text-color: #f2f3f5;
		--primary-color: #16214d;
		--primary-hover-color: #cfcfcf;
		--secondary-color: #4e5058;
		--secondary-hover-color: #3a3b40;
	}

	nav {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 20px 32px;
		background: var(--primary-color);
		width: 100%;
		box-shadow: 0 4px 12px rgb(0 0 0 / 25%);
		position: sticky;
		top: 0;
		z-index: 10;
	}

	.navigation-content {
		display: flex;
		align-items: center;
		gap: 32px;
	}

	.menu-toggle {
		display: none;
	}

	.nav-button {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border-radius: 25px;
		padding: 12px 15px;
		border: 0;
		font: inherit;
		font-weight: 500;
		cursor: pointer;
		text-decoration: none;
		background: white;
		color: var(--primary-color);
		transition: background-color 220ms ease;
	}

	.nav-button:hover {
		background: var(--primary-hover-color);
	}

	.login-logout {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.branding {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}

	.branding .logo-text {
		display: flex;
		color: var(--text-color);
		flex-direction: column;
		align-items: flex-start;
	}

	.navigation-links {
		display: flex;
		align-items: center;
		gap: 32px;
	}

	nav a {
		color: #f2f3f5;
		text-decoration: none;
		font-weight: 500;
		transition: color 220ms ease;
	}

	nav a {
		margin-right: 6px;
		transition:
			color 220ms ease,
			transform 220ms ease;
	}

	.navigation-links a:hover {
		color: var(--primary-hover-color);
	}

	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		min-height: 100vh;
		display: block;
		font-family: system-ui, sans-serif;
		background: #d1d1d1;
		color: #f2f3f5;
	}

	.label {
		color: #b5bac1;
		font-size: 13px;
	}

	/* Expand the navigation into a touch-friendly menu on narrower viewports. */
	@media (max-width: 1200px) {
		.navigation {
			flex-wrap: wrap;
			padding: 20px 25px;
		}

		.menu-toggle {
			width: 44px;
			height: 44px;
			display: grid;
			place-items: center;
			border: 1px solid rgb(255 255 255 / 28%);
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

		.navigation-content {
			display: none;
			flex-basis: 100%;
			align-items: flex-start;
			flex-direction: column;
			gap: 20px;
			padding: 20px 0 4px;
		}

		.navigation-content.open {
			display: flex;
			margin-top: 20px;
			border-top: 1px solid rgb(255 255 255 / 28%);
		}

		.navigation-links {
			align-items: flex-start;
			flex-direction: column;
			gap: 16px;
		}
	}

	@media (max-width: 350px) {
		.navigation.menu-open .branding {
			display: none;
		}
	}
</style>
