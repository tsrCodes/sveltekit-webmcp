import { SITE, ogImagePath, pageTitle, siteUrl } from './site.js';

export type JsonLd = Record<string, unknown>;

export interface PageInfo {
	pathname: string;
	/** Page title without the site name; the home page has none. */
	title?: string;
	description: string;
}

const AUTHOR = { '@type': 'Person', name: SITE.author.name, url: SITE.author.url };
const WEBSITE_ID = `${SITE.url}/#website`;

function website(): JsonLd {
	return {
		'@type': 'WebSite',
		'@id': WEBSITE_ID,
		name: SITE.name,
		url: siteUrl('/'),
		description: SITE.description
	};
}

function sourceCode(): JsonLd {
	return {
		'@type': 'SoftwareSourceCode',
		name: SITE.name,
		description: SITE.description,
		url: siteUrl('/'),
		codeRepository: SITE.repository,
		programmingLanguage: ['TypeScript', 'Svelte'],
		license: 'https://opensource.org/licenses/MIT',
		author: AUTHOR
	};
}

function article({ pathname, title, description }: PageInfo): JsonLd {
	return {
		'@type': 'TechArticle',
		headline: pageTitle(title),
		description,
		url: siteUrl(pathname),
		image: siteUrl(ogImagePath(pathname)),
		author: AUTHOR,
		isPartOf: { '@id': WEBSITE_ID }
	};
}

function breadcrumbs({ pathname, title }: PageInfo): JsonLd {
	const crumbs = [
		{ name: SITE.name, url: siteUrl('/') },
		{ name: title, url: siteUrl(pathname) }
	];
	return {
		'@type': 'BreadcrumbList',
		itemListElement: crumbs.map((crumb, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: crumb.name,
			item: crumb.url
		}))
	};
}

/** schema.org data for a page: the site itself on the home page, an article elsewhere. */
export function structuredData(page: PageInfo): JsonLd {
	const graph = page.title
		? [website(), article(page), breadcrumbs(page)]
		: [website(), sourceCode()];
	return { '@context': 'https://schema.org', '@graph': graph };
}

/**
 * A `<script type="application/ld+json">` tag. `<` is escaped so text in the
 * data can never close the tag early.
 */
export function jsonLdScript(data: JsonLd): string {
	const json = JSON.stringify(data).replaceAll('<', '\\u003c');
	return `<script type="application/ld+json">${json}</script>`;
}
