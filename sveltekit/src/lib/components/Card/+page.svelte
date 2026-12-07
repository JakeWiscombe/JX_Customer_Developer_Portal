<svelte:head>
	<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.3.1/css/all.min.css" crossorigin="anonymous"/>
	
	<link href="https://fonts.googleapis.com/css2?family=League+Spartan:wght@100..900&display=swap" rel="stylesheet">

	<link href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,100;1,200;1,300;1,400;1,500;1,600;1,700;1,800;1,900&display=swap" rel="stylesheet">
</svelte:head>

<script lang="ts">
    import '../../../routes/global.css';

    // The parent supplies content and artwork; the card becomes a link only when `link` is provided.
    let {
        title,
        description,
        image,
        icon = '',
        imageAlt = title,
        link
    }: 
    {
        title: string;
        description: string;
        image: string;
        icon?: string;
        imageAlt?: string;
        link?: string;
    } = $props();

</script>

<!-- Reusable editorial card: artwork on top, article metadata and destination below. -->
<svelte:element
    this={link ? 'a' : 'article'}
    href={link}
    target={link?.startsWith('http') ? '_blank' : undefined}
    class="card"
>
    <div class="cover" role="img" aria-label={imageAlt}>
        <img src={image} alt={imageAlt} />
        <div class="cover-shade"></div>
    </div>

    <div class="content">
        <div class="icon" aria-hidden="true">
            <i class={icon}></i>
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
        <span class="read-link">
            {link ? 'Read more' : 'Learn more'}
            <i class="fa-solid fa-arrow-right-long"></i>
        </span>
    </div>
</svelte:element>

<style>

    /* Card surface and image cover. */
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
		font-family: "Poppins", sans-serif;
		background: #f3f5f9;
		color: var(--background-color);
	}

	.card {
        min-width: 300px;
        flex: 1 0 300px;
		overflow: hidden;
		border: 1px solid rgba(22, 38, 69, 0.06);
		border-radius: 25px;
		background: #fff;
		box-shadow: 0 12px 32px rgba(24, 39, 68, 0.12);
		color: inherit;
		text-decoration: none;
		transition: transform 160ms ease, box-shadow 160ms ease;
	}

	a.card:hover {
		transform: translateY(-3px);
		box-shadow: 0 16px 36px rgba(24, 39, 68, 0.16);
	}

	a.card:focus-visible {
		outline: 3px solid rgba(8, 118, 249, 0.35);
		outline-offset: 4px;
	}

	.cover {
		position: relative;
		height: 250px;
		overflow: hidden;
		background: var(--primary-color);
	}

	.cover img {
		width: 100%;
		height: 100%;
		display: block;
		object-fit: cover;
		object-position: center 48%;
		filter: saturate(0.82);
	}

	.cover-shade {
		position: absolute;
		inset: 0;
		background: linear-gradient(110deg, rgba(6, 18, 43, 0.48), rgba(11, 33, 72, 0.12));
	}

	/* Card copy, icon badge, and article link. */
	.content {
		position: relative;
		padding: 25px;
	}

	.icon {
		position: absolute;
		bottom: 175px;
		/* left: 16px; */
		width: 42px;
		height: 42px;
		display: grid;
		place-items: center;
		border-radius: 10px;
		background: #fff;
		box-shadow: 0 3px 12px rgba(20, 46, 83, 0.14);
	}

	.icon i {
		color: #1680ff;
		font-size: 26px;
	}

	h1 {
		margin: 0 0 7px;
		font-size: 18px;
		font-weight: 600;
		letter-spacing: -0.55px;
		line-height: 1.3;
	}

	p {
		margin: 0;
		color: #526078;
		font-size: 14px;
		line-height: 1.55;
	}

	.read-link {
		width: fit-content;
		margin-top: 13px;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: #0876f9;
		font-size: 13px;
		font-weight: 750;
		text-decoration: none;
	}

	.read-link:hover {
		color: #005acb;
	}

	.read-link:focus-visible {
		outline: 3px solid rgba(8, 118, 249, 0.35);
		outline-offset: 4px;
		border-radius: 3px;
	}

	@media (max-width: 420px) {
		.cover {
			height: 138px;
		}
	}
</style>
