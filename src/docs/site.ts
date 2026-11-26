/** Facts about the docs site that link previews, feeds and agents read. */
export const SITE = {
	name: 'sveltekit-webmcp',
	description:
		'Docs and live demos for sveltekit-webmcp: let AI agents use your SvelteKit app through tools you define.',
	/** Production origin. Canonical links, sitemaps and preview images all point here. */
	url: 'https://sveltekit-webmcp.vercel.app',
	repository: 'https://github.com/tsrCodes/sveltekit-webmcp',
	author: { name: 'Oggy', url: 'https://github.com/tsrCodes' },
	themeColor: { light: '#fcfcfa', dark: '#0e0f12' }
} as const;

/** Preview image name for the home page; docs pages use their slug. */
export const HOME_IMAGE = 'home';

/** Absolute URL on the production site. */
export function siteUrl(pathname: string): string {
	return new URL(pathname, SITE.url).href;
}

/** `Tools · sveltekit-webmcp`, or just the site name for the home page. */
export function pageTitle(title?: string): string {
	return title ? `${title} · ${SITE.name}` : SITE.name;
}

/** Docs slug for a `/docs/<slug>` path, or undefined for any other page. */
export function docSlug(pathname: string): string | undefined {
	const match = /^\/docs\/([^/]+)$/.exec(pathname);
	return match?.[1];
}

/** Path of the preview image for a page: `/og/home.png` or `/og/<slug>.png`. */
export function ogImagePath(pathname: string): string {
	return `/og/${docSlug(pathname) ?? HOME_IMAGE}.png`;
}
