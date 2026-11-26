import { DOC_PAGES } from '#docs/features.js';
import { siteUrl } from '#docs/site.js';
import type { RequestHandler } from './$types';

export const prerender = true;

export const GET: RequestHandler = () => {
	// Paths are fixed slugs from DOC_PAGES, so they need no XML escaping
	const urls = ['/', ...DOC_PAGES.map((doc) => `/docs/${doc.slug}`)]
		.map((path) => `\t<url><loc>${siteUrl(path)}</loc></url>`)
		.join('\n');
	const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
	return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
};
