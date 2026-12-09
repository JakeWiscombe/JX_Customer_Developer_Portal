<script lang="ts">
    import '../../../routes/global.css'
    import { onMount } from 'svelte';
    import Swiper from 'swiper';
    import { Autoplay, EffectFade, Pagination } from 'swiper/modules';
    import 'swiper/css';
    import 'swiper/css/effect-fade';
    import 'swiper/css/pagination';

    type HeroSlide = {
        text: string;
        description: string;
        image: string;
    };

    let swiperContainer: HTMLDivElement;
    let paginationElement: HTMLDivElement;

    // The parent page supplies slide content; this component owns Swiper setup and cleanup.
    let { slides }: { slides: HeroSlide[] } = $props();

    // Initialize autoplay/fade/pagination only after the bound DOM elements exist.
    onMount(() => {
        const swiper = new Swiper(swiperContainer, {
            modules: [Autoplay, EffectFade, Pagination],
            effect: 'fade',
            fadeEffect: {
                crossFade: true
            },
            loop: slides.length > 1,
            autoplay: slides.length > 1
                ? {
                    delay: 5000,
                    disableOnInteraction: false
                }
                : false,
            pagination: {
                el: paginationElement,
                clickable: true,
                dynamicBullets: true,
                dynamicMainBullets: 3
            }
        });

        // Destroy the slideshow and removes its styles when this component unmounts.
        return () => swiper.destroy(true, true);
    });
</script>

<svelte:head>
	<title>JX Modifications - Customer & Developer Portal</title>
	<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.3.1/css/all.min.css" crossorigin="anonymous"/>
	
	<link href="https://fonts.googleapis.com/css2?family=League+Spartan:wght@100..900&display=swap" rel="stylesheet">

	<link href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,100;1,200;1,300;1,400;1,500;1,600;1,700;1,800;1,900&display=swap" rel="stylesheet">
</svelte:head>

<!-- Full-width slideshow: each slide uses its image as a CSS background behind its copy. -->
<section class="hero-slideshow">
    <div class="swiper" bind:this={swiperContainer}>
        <div class="swiper-wrapper">
            {#each slides as slide, index (index)}
                <div class="swiper-slide" style={`--slide-image: url("${slide.image}")`}>
                    <div class="hero-content">
                        <h1>{slide.text}</h1>
                        <p>{slide.description}</p>
                    </div>
                </div>
            {/each}
        </div>
        <div class="swiper-pagination" bind:this={paginationElement}></div>
    </div>
</section>

<style>
    /* Slideshow sizing, background treatment, and text placement. */
    :global(*) {
        font-family: "Poppins", sans-serif;
        box-sizing: border-box;
        margin: 0;
        padding: 0;
    }

    .hero-slideshow {
        --slide-fade-background: #090c1c;
    }

    .swiper, .swiper-slide {
        height: 75vh;
        background-color: var(--slide-fade-background);
    }

    .swiper-slide {
        display: flex;
        align-items: center;
        padding: 5rem 10rem;
        background-image:
            linear-gradient(135deg, rgba(9, 12, 28, 0.88), rgba(9, 12, 28, 0.42)),
            linear-gradient(0deg, rgba(9, 12, 28, 0.25), transparent 55%),
            var(--slide-image, none);
        background-position: center;
        background-size: cover;
    }

    .hero-content {
        color: white;
    }

    .hero-content h1 {
        font-size: clamp(2.75rem, 8vw, 5.75rem);
        color: var(--text-color);
        width: 65%;
        line-height: 1.05;
        letter-spacing: -0.055em;
    }

    .hero-content p {
        margin-top: 1.5rem;
        color: var(--secondary-text-color);
        font-size: clamp(1.05rem, 2vw, 1.25rem);
        line-height: 1.65;
    }

    .swiper-pagination {
        --swiper-pagination-color: #fff;
        --swiper-pagination-bullet-inactive-color: rgba(255, 255, 255, 0.5);
        --swiper-pagination-bullet-inactive-opacity: 1;
        --swiper-pagination-bullet-size: 10px;
        --swiper-pagination-bullet-horizontal-gap: 7.5px;
        bottom: 2rem;
    }

    .swiper-pagination :global(.swiper-pagination-bullet) {
        transition: width 180ms ease, background-color 180ms ease;
    }

    .swiper-pagination :global(.swiper-pagination-bullet-active) {
        width: 28px;
        border-radius: 999px;
    }

    @media (max-width: 1440px) {
        .hero-content h1 {
            width: 100%;
        }
    }

    @media (max-width: 1024px) {
        .swiper-slide {
            padding: 5rem 2.5rem;
        }

        .hero-content h1 {
            width: 80%;
            line-height: 1.05;
            letter-spacing: -0.055em;
        }
    }
</style>
