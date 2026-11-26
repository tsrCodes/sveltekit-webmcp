// Draws the 1200x630 link-preview cards at build time: satori lays out the
// card as SVG, resvg turns it into a PNG.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import logoSvg from '#docs/assets/logo.svg?raw';
import { SITE } from './site.js';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

const COLORS = {
	bg: '#0b0b0c',
	fg: '#fafafa',
	muted: '#a1a1aa',
	grey: '#9a9a9a',
	brand: '#ff3e00'
};
const LOGO = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString('base64')}`;
/** Titles longer than this get a smaller font so they fit on one line. */
const LONG_TITLE = 18;

export interface OgCard {
	/** Small label above the title, e.g. `Docs`. */
	eyebrow?: string;
	title: string;
	description: string;
}

interface Node {
	type: string;
	props: { style?: Record<string, unknown>; children?: unknown; [key: string]: unknown };
}

function el(type: string, style: Record<string, unknown>, children?: unknown): Node {
	return { type, props: { style, children } };
}

type FontWeight = 400 | 600 | 700;
let fonts: Promise<{ name: string; data: Buffer; weight: FontWeight }[]> | undefined;

/** Satori needs WOFF or TTF, so this reads @fontsource/inter rather than the variable WOFF2. */
function loadFonts() {
	const fontDir = join(
		dirname(createRequire(import.meta.url).resolve('@fontsource/inter/package.json')),
		'files'
	);
	const load = async (weight: FontWeight) => {
		const path = join(fontDir, `inter-latin-${weight}-normal.woff`);
		try {
			return { name: 'Inter', data: await readFile(path), weight };
		} catch (cause) {
			throw new Error(`Preview images need ${path} from @fontsource/inter`, { cause });
		}
	};
	fonts ??= Promise.all([load(400), load(600), load(700)]);
	return fonts;
}

function header(): Node {
	return el('div', { display: 'flex', alignItems: 'center', gap: 24 }, [
		{ type: 'img', props: { src: LOGO, width: 84, height: 84 } },
		el('div', { display: 'flex', fontSize: 44, fontWeight: 700, letterSpacing: -1 }, [
			el('span', { color: COLORS.grey }, 'sveltekit-'),
			el('span', { color: COLORS.brand }, 'webmcp')
		])
	]);
}

function body({ eyebrow, title, description }: OgCard): Node {
	const titleSize = title.length > LONG_TITLE ? 64 : 96;
	return el('div', { display: 'flex', flexDirection: 'column', gap: 20 }, [
		...(eyebrow
			? [el('div', { color: COLORS.brand, fontSize: 28, fontWeight: 600 }, eyebrow.toUpperCase())]
			: []),
		el('div', { fontSize: titleSize, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }, title),
		el('div', { color: COLORS.muted, fontSize: 34, lineHeight: 1.3, maxWidth: 1000 }, description)
	]);
}

function footer(): Node {
	return el(
		'div',
		{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 26 },
		[
			el('div', { color: COLORS.muted }, new URL(SITE.url).host),
			el(
				'div',
				{
					color: '#d4d4d8',
					border: '1px solid #3f3f46',
					borderRadius: 999,
					padding: '10px 24px',
					fontSize: 24
				},
				'pnpm add sveltekit-webmcp'
			)
		]
	);
}

function card(content: OgCard): Node {
	// Satori adds padding on top of a box's size, which pushes the footer off
	// the canvas. So the root has no padding and the column inside uses margins.
	const column = el(
		'div',
		{
			display: 'flex',
			flexDirection: 'column',
			justifyContent: 'space-between',
			flexGrow: 1,
			margin: '72px 80px'
		},
		[header(), body(content), footer()]
	);
	return el(
		'div',
		{
			width: OG_WIDTH,
			height: OG_HEIGHT,
			display: 'flex',
			color: COLORS.fg,
			fontFamily: 'Inter',
			backgroundColor: COLORS.bg,
			backgroundImage:
				'radial-gradient(circle at 90% 10%, rgba(255, 62, 0, 0.24), rgba(11, 11, 12, 0) 45%)'
		},
		[column]
	);
}

/** A preview card as PNG bytes. */
export async function renderOgImage(content: OgCard): Promise<Uint8Array<ArrayBuffer>> {
	const svg = await satori(card(content) as Parameters<typeof satori>[0], {
		width: OG_WIDTH,
		height: OG_HEIGHT,
		fonts: await loadFonts()
	});
	return new Uint8Array(new Resvg(svg).render().asPng());
}
