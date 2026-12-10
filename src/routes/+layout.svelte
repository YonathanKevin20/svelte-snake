<script lang="ts">
	// Latin only: the game shows nothing else, and every font file is precached for offline play.
	import '@fontsource/press-start-2p/latin-400.css';
	import '#lib/styles/theme.css';
	import { asset } from '$app/paths';
	import favicon from '#lib/assets/favicon.svg';
	import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL, SOCIAL_IMAGE } from '#lib/site.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="manifest" href={asset('manifest.webmanifest')} />
	<link rel="apple-touch-icon" href={asset('apple-touch-icon.png')} />
	<link rel="canonical" href="{SITE_URL}/" />

	<!-- Link previews (Threads, LinkedIn, Slack, X, ...). Crawlers read these from the prerendered
	     HTML, and they need absolute URLs, which is why the image is not asset()-relative. -->
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={SITE_TITLE} />
	<meta property="og:title" content={SITE_TITLE} />
	<meta property="og:description" content={SITE_DESCRIPTION} />
	<meta property="og:url" content="{SITE_URL}/" />
	<meta property="og:image" content="{SITE_URL}/{SOCIAL_IMAGE.file}" />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content={String(SOCIAL_IMAGE.width)} />
	<meta property="og:image:height" content={String(SOCIAL_IMAGE.height)} />
	<meta property="og:image:alt" content={SOCIAL_IMAGE.alt} />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={SITE_TITLE} />
	<meta name="twitter:description" content={SITE_DESCRIPTION} />
	<meta name="twitter:image" content="{SITE_URL}/{SOCIAL_IMAGE.file}" />
	<meta name="twitter:image:alt" content={SOCIAL_IMAGE.alt} />
</svelte:head>

{@render children()}
