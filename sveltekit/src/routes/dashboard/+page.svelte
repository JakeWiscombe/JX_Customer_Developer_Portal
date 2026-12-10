<script>
	import DashboardNavigation from '#lib/components/DashboardNavigation/+page.svelte';
    import Cta from '#lib/components/Cta/+page.svelte'
    import Card from '#lib/components/Card/+page.svelte';

	// These imported assets are passed to Hero and reused as card artwork below.
	import slide1Image from '#lib/components/Hero/assets/1.png';
	import slide2Image from '#lib/components/Hero/assets/2.png';
	import slide3Image from '#lib/components/Hero/assets/3.png';
	import slide4Image from '#lib/components/Hero/assets/4.png';
	import slide5Image from '#lib/components/Hero/assets/5.png';

    // Shared spacing rules also used by the knowledge page.
	import '../global.css'

	let { data } = $props();

	// Each dashboard tile connects a label, icon style, and route/external link to the card renderer below.
	const cards = [
		{ title: 'My Orders', description: 'Track and manage your custom development orders', icon: 'fa-solid fa-bag-shopping', image: slide1Image, href: '/dashboard/orders' },
		{ title: 'My Stats', description: 'Order history, spending analytics and insights', icon: 'fa-solid fa-chart-bar', image: slide2Image, href: '/dashboard/stats' },
		{ title: 'Support', description: 'Get help from our team directly on Discord', icon: 'fa-solid fa-comments', image: slide3Image, href: 'https://discord.gg/abYTDp3pHZ' },
		{ title: 'Downloads', description: 'Access and download your completed project files', icon: 'fa-solid fa-download', image: slide4Image, href: '/dashboard/downloads' }
	];
</script>

<div class="dashboard-shell">
    <DashboardNavigation />
    <div class="page-content">
        <!-- Personalized summary from the authenticated user returned by the page server load. -->
		<header class="welcome-panel">
			<div class="eyebrow"><span class="sparkle">✦</span> Welcome back</div>
            <h1>Good morning, <span>{data.user.username}</span></h1>
			<p>Here's an overview of your JX account.</p>
		</header>

        <div class="card-section">
            {#each cards as card}
                <Card
                    title={card.title}
                    description={card.description}
                    icon={card.icon}
                    image={card.image}
                    imageAlt={card.title}
                    link={card.href}
                />
            {/each}
        </div>

        <Cta
            title="Interested in joining the team?"
            description="Take a look at our variety of vacancies currently available on our careers page and apply directly from your dashboard."
            image={slide5Image}
            tagline="Positions closing very soon"
            icon="fa-regular fa-clock"
	    />

        <footer>
            <span>© 2026 JX Modifications</span>
            <span>•</span>
            <span><a href="/privacy">Privacy Policy</a></span>
            <span>•</span>
            <span><a href="/terms">Terms of Service</a></span>
        </footer>


    </div>
</div>

<style>
	/* Dashboard shell and shared heading/panel layout. */
	:root {
		--background-color: #2b2d31;
		--text-color: #f2f3f5;
		--primary-color: #16214d;
		--primary-hover-color: #cfcfcf;
		--secondary-color: #4e5058;
		--secondary-hover-color: #3a3b40;
	}

	:global(*) {
		box-sizing: border-box;
	}

	:global(body) {
		margin: 0;
		color: var(--primary-color);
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
		width: min(100% - 224px, 1440px);
		margin: 0 auto;
		padding: 28px 32px 24px;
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

	footer {
		margin-top: 25px;
		color: #9aa4bb;
		font-size: 10px;
	}

	footer span {
		padding: 0 5px;
	}

	.card-section {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 25px;
		justify-content: center;
		align-content: start;
		align-items: start;
	}

	/* Reflow the dashboard cards and permission summary for tablet and mobile widths. */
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
		.dashboard-shell {
			display: block;
		}

		.page-content {
			width: 100%;
			padding: 18px 14px;
		}

		.welcome-panel {
			min-height: 132px;
			padding: 20px;
		}
	}
</style>