import { error } from '@sveltejs/kit';
import { agentMarkdown } from '#docs/agent-markdown.js';
import { docSource } from '#docs/content.server.js';
import { DOC_PAGES, findDocPage } from '#docs/features.js';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;

export const entries: EntryGenerator = () => DOC_PAGES.map((doc) => ({ slug: doc.slug }));

export const GET: RequestHandler = ({ params }) => {
	const doc = findDocPage(params.slug);
	if (!doc) error(404, 'Not found');
	return new Response(agentMarkdown(doc, docSource(doc)), {
		headers: { 'content-type': 'text/markdown; charset=utf-8' }
	});
};
