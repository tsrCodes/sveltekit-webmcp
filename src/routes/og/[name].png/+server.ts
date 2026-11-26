import { error } from '@sveltejs/kit';
import { DOC_PAGES } from '#docs/features.js';
import { type OgCard, renderOgImage } from '#docs/og-image.server.js';
import { HOME_IMAGE } from '#docs/site.js';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;

const CARDS: Record<string, OgCard> = {
	[HOME_IMAGE]: {
		title: 'Let AI agents use your SvelteKit app',
		description: 'WebMCP tools from components, remote functions and form actions.'
	},
	...Object.fromEntries(
		DOC_PAGES.map((doc) => [
			doc.slug,
			{ eyebrow: 'Docs', title: doc.title, description: doc.description }
		])
	)
};

export const entries: EntryGenerator = () => Object.keys(CARDS).map((name) => ({ name }));

export const GET: RequestHandler = async ({ params }) => {
	const card = CARDS[params.name];
	if (!card) error(404, 'Not found');
	return new Response(await renderOgImage(card), {
		headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }
	});
};
