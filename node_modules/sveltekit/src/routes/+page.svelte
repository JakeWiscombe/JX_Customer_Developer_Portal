<script>
	// The landing page composes these reusable visual sections.
	import Hero from '#lib/components/Hero/+page.svelte';
	import DefaultNavigation from '#lib/components/DefaultNavigation/+page.svelte';
	import Card from '#lib/components/Card/+page.svelte';
	import Cta from '#lib/components/Cta/+page.svelte'

	// Shared spacing rules also used by the knowledge page.
	import '../routes/global.css'

	// These imported assets are passed to Hero and reused as card artwork below.
	import slide1Image from '#lib/components/Hero/assets/1.png';
	import slide2Image from '#lib/components/Hero/assets/2.png';
	import slide3Image from '#lib/components/Hero/assets/3.png';
	import slide4Image from '#lib/components/Hero/assets/4.png';
	import slide5Image from '#lib/components/Hero/assets/5.png';

	// Hero receives one data object per slide; the Hero component renders and rotates the supplied images/text.
	const heroSlides = [
		{
			text: 'Your experience all in one place.',
			description: 'Manage custom orders, access resources and stay connected with the community.',
			image: slide1Image
		},
		{
			text: 'Your custom orders, made simple.',
			description: 'View progress, payment options and completed files directly from your customer portal.',
			image: slide2Image
		},
		{
			text: 'Helpful information, when you need it.',
			description: 'Explore guides, documentation and helpful information in our knowledge base.',
			image: slide3Image
		},
		{
			text: 'Become part of our growing community.',
			description: 'Explore current opportunities and find out how you could become part of our team.',
			image: slide4Image
		},
		{
			text: 'We\'re more than just a store.',
			description: 'Join our community, get support and stay connected with everything happening.',
			image: slide5Image
		},
	];
</script>

<DefaultNavigation />
<Hero slides={heroSlides} />
<div class="page-content">
	<!-- Reusable resource cards followed by a full-width careers callout. -->
	<div class="card-section" style="display: flex; flex-wrap: wrap; gap: 25px; justify-content: center;">
		<Card
			title="Getting Started with JX"
			description="Everything you need to know as a new customer, from accounts to orders."
			image={slide1Image}
			icon="fa-regular fa-hand"
			imageAlt="Laptop displaying the JX welcome screen"
			link="/getting-started"
		/>
		<Card
			title="Frequently Asked Questions"
			description="Find answers to common questions about our services and products."
			image={slide2Image}
			icon="fa-regular fa-question-circle"
			imageAlt="Frequently asked questions preview"
			link="/faq"
		/>
		<Card
			title="Explore Our Resources"
			description="Find guides, documentation and helpful information in our knowledge base."
			image={slide3Image}
			icon="fa-regular fa-file-lines"
			imageAlt="Resources and documentation preview"
			link="/knowledge"
		/>
	</div>

	<Cta
		title="Interested in joining the team?"
		description="Take a look at our variety of vacancies currently available on our careers page and apply directly from your dashboard."
		image={slide5Image}
		tagline="Positions closing very soon"
		icon="fa-regular fa-clock"
		link="/careers"
	/>

</div>