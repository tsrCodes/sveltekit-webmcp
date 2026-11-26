import { pngToIco, renderIcon } from '#docs/icons.server.js';
import type { RequestHandler } from './$types';

export const prerender = true;

const SIZE = 32;

export const GET: RequestHandler = () =>
	new Response(pngToIco(renderIcon(SIZE), SIZE), {
		headers: { 'content-type': 'image/x-icon', 'cache-control': 'public, max-age=86400' }
	});
