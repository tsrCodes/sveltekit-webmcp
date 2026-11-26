<script lang="ts">
	import { SITE, docSlug, ogImagePath, pageTitle, siteUrl } from '#docs/site.js';
	import { jsonLdScript, structuredData } from '#docs/structured-data.js';

	interface Props {
		/** Page title without the site name. Leave it out on the home page. */
		title?: string;
		description: string;
		/** The page's path, e.g. `/docs/tools`. */
		pathname: string;
	}

	let { title, description, pathname }: Props = $props();

	const fullTitle = $derived(pageTitle(title));
	const url = $derived(siteUrl(pathname));
	const image = $derived(siteUrl(ogImagePath(pathname)));
	const imageAlt = $derived(`${fullTitle}: ${description}`);
	const markdown = $derived(docSlug(pathname) ? `${pathname}.md` : undefined);
	const jsonLd = $derived(jsonLdScript(structuredData({ pathname, title, description })));
</script>

<svelte:head>
	<title>{fullTitle}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={url} />
	{#if markdown}
		<link rel="alternate" type="text/markdown" href={markdown} />
	{/if}
	<meta property="og:type" content={title ? 'article' : 'website'} />
	<meta property="og:site_name" content={SITE.name} />
	<meta property="og:locale" content="en_US" />
	<meta property="og:title" content={fullTitle} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={url} />
	<meta property="og:image" content={image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content={imageAlt} />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={fullTitle} />
	<meta name="twitter:description" content={description} />
	<meta name="twitter:image" content={image} />
	<meta name="twitter:image:alt" content={imageAlt} />
	<!-- Built from site config and page data; jsonLdScript escapes `<`. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html jsonLd}
</svelte:head>
