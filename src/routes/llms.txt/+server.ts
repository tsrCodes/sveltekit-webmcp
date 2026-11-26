import { DOC_PAGES } from '#docs/features.js';
import { SITE, siteUrl } from '#docs/site.js';
import type { RequestHandler } from './$types';

export const prerender = true;

export const GET: RequestHandler = () => {
	const pages = DOC_PAGES.map(
		(doc) => `- [${doc.title}](${siteUrl(`/docs/${doc.slug}.md`)}): ${doc.description}`
	);
	const body = [
		`# ${SITE.name}`,
		`> ${SITE.description}`,
		`Install with \`pnpm add sveltekit-webmcp\`. Source: ${SITE.repository}`,
		`## Docs\n\n${pages.join('\n')}`
	].join('\n\n');
	return new Response(`${body}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
