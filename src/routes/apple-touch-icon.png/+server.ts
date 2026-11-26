import { renderIcon } from '#docs/icons.server.js';
import { SITE } from '#docs/site.js';
import type { RequestHandler } from './$types';

export const prerender = true;

/** iOS asks for 180 px, ignores SVG, and rounds the corners itself. */
const SIZE = 180;
/** Keeps the glyph clear of the corners iOS rounds off. */
const PADDING = 0.12;

export const GET: RequestHandler = () =>
	new Response(renderIcon(SIZE, { background: SITE.themeColor.light, padding: PADDING }), {
		headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }
	});
