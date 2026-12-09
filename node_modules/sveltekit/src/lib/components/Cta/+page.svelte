<script lang="ts">
    import '../../../routes/global.css';

    // The parent provides callout copy, artwork, and optional icon/link content.
    let {
        title,
        description,
        image,
        tagline,
        icon = '',
        imageAlt = title,
        link = '#'
    }: 
    {
        title: string;
        description: string;
        image: string;
        tagline: string;
        icon?: string;
        imageAlt?: string;
        link?: string;
    } = $props();
</script>

<!-- Image-backed promotional callout composed of a short tagline and main copy. -->
<div class="call-to-action banner" style={`--cta-background-image: url("${image}")`}>
    <div class="tagline">
        <i class={icon}></i>
        <p><span class="label">{tagline}</span></p>
    </div>

    <div class="content">
        <h1 class="title">{title}</h1>
        <p class="description">{description}</p>
    </div>
    
</div>

<style>

    /* Contrast overlay and flexible callout layout keep text readable over the supplied image. */
    :root {
		--background-color: #2b2d31;
		--text-color: #f2f3f5;
		--primary-color: #16214d;
		--primary-hover-color: #cfcfcf;
		--secondary-color: #4e5058;
		--secondary-hover-color: #3a3b40;
	}

    .call-to-action {
        display: flex;
        justify-content: left;
        text-align: left;
        flex-direction: column;
        background-color: var(--primary-color);
        background-image: linear-gradient(90deg, rgb(22 33 77 / 88%), rgb(22 33 77 / 25%)), var(--cta-background-image);
        background-position: center;
        background-size: cover;
        padding: 100px 50px;
        border-radius: 25px;
        gap: 15px;
    }

    .call-to-action .content {
        display: flex;
        justify-content: center;
        flex-direction: column;
        color: var(--text-color);
        gap: 10px;
    }

    .tagline {
        display: flex;
        width:fit-content;
        align-items: center;
        background-color: #ffffff;
        gap: 10px;
        padding: 6px 12px;
        border-radius: 20px;
        color: var(--primary-color);
        font-weight: 500;
    }

    .tagline p {
        margin: 0;
    }

    .call-to-action .title {
        line-height: 1.25;
        color: var(--text-color);
    }

    .call-to-action .description {
		font-size: 1rem;
		color: var(--secondary-text-color);
    }

    @media (max-width: 1200px) {
        .call-to-action {
            padding: 50px 25px;
        }

        .call-to-action .label {
            font-size: 14px;
        }
    }
</style>