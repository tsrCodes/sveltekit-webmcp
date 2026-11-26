import { describe, expect, it } from 'vitest';
import { SITE, docSlug, ogImagePath, pageTitle, siteUrl } from './site.js';
import { jsonLdScript, structuredData } from './structured-data.js';

describe('site helpers', () => {
	it('builds absolute URLs on the production origin', () => {
		expect(siteUrl('/docs/tools')).toBe(`${SITE.url}/docs/tools`);
	});

	it('titles pages with the site name', () => {
		expect(pageTitle('Tools')).toBe('Tools · sveltekit-webmcp');
		expect(pageTitle()).toBe('sveltekit-webmcp');
	});

	it('maps pages to their preview image', () => {
		expect(docSlug('/docs/kit')).toBe('kit');
		expect(docSlug('/')).toBeUndefined();
		expect(docSlug('/docs/kit/extra')).toBeUndefined();
		expect(ogImagePath('/docs/kit')).toBe('/og/kit.png');
		expect(ogImagePath('/')).toBe('/og/home.png');
	});
});

describe('structured data', () => {
	it('describes the site and its source on the home page', () => {
		const data = structuredData({ pathname: '/', description: SITE.description });
		const types = (data['@graph'] as { '@type': string }[]).map((node) => node['@type']);
		expect(types).toEqual(['WebSite', 'SoftwareSourceCode']);
	});

	it('describes a docs page as an article with breadcrumbs', () => {
		const data = structuredData({ pathname: '/docs/kit', title: 'Kit', description: 'Remote' });
		const [, article, crumbs] = data['@graph'] as Record<string, unknown>[];
		expect(article).toMatchObject({
			'@type': 'TechArticle',
			headline: 'Kit · sveltekit-webmcp',
			url: `${SITE.url}/docs/kit`,
			image: `${SITE.url}/og/kit.png`
		});
		expect(crumbs).toMatchObject({ '@type': 'BreadcrumbList' });
	});

	it('escapes < so data cannot close the script tag', () => {
		const tag = jsonLdScript({ name: '</script><script>alert(1)</script>' });
		expect(tag.match(/<\/script>/g)).toHaveLength(1);
		expect(tag).toContain('\\u003c/script>');
	});
});
