// PNG and ICO versions of the SVG favicon, for clients that cannot use SVG:
// iOS home-screen icons, crawlers that fetch /favicon.ico, older browsers.
import { Resvg } from '@resvg/resvg-js';
import favicon from '#docs/assets/favicon.svg?raw';

export interface IconOptions {
	/** Fill behind the glyph. Default: transparent. */
	background?: string;
	/** Empty space around the glyph, as a fraction of the icon's width. Default 0. */
	padding?: number;
}

const VIEW_BOX = /viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/;

/** The SVG with its viewBox grown so the drawing sits inside a margin. */
function withPadding(svg: string, padding: number): string {
	if (padding === 0) return svg;
	return svg.replace(VIEW_BOX, (_, x, y, width, height) => {
		const margin = Number(width) * padding;
		return `viewBox="${Number(x) - margin} ${Number(y) - margin} ${Number(width) + 2 * margin} ${Number(height) + 2 * margin}"`;
	});
}

/** The favicon drawn as a square PNG, `size` pixels wide. */
export function renderIcon(
	size: number,
	{ background, padding = 0 }: IconOptions = {}
): Uint8Array<ArrayBuffer> {
	const svg = withPadding(favicon, padding);
	const png = new Resvg(svg, { fitTo: { mode: 'width', value: size }, background })
		.render()
		.asPng();
	return new Uint8Array(png);
}

const ICO_HEADER_BYTES = 6;
const ICO_ENTRY_BYTES = 16;
const ICO_MAX_SIZE = 256;

/**
 * Wrap one square PNG in an ICO container. Every browser since IE Vista reads
 * PNG data inside an ICO, so there is no need to re-encode it as a bitmap.
 */
export function pngToIco(png: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
	if (!Number.isInteger(size) || size < 1 || size > ICO_MAX_SIZE) {
		throw new RangeError(`ICO icons are 1 to ${ICO_MAX_SIZE} px, got ${size}`);
	}
	const offset = ICO_HEADER_BYTES + ICO_ENTRY_BYTES;
	const ico = new Uint8Array(offset + png.length);
	const view = new DataView(ico.buffer);
	view.setUint16(2, 1, true); // type: icon
	view.setUint16(4, 1, true); // one image
	// Width and height are one byte each, and 0 means 256
	view.setUint8(6, size % ICO_MAX_SIZE);
	view.setUint8(7, size % ICO_MAX_SIZE);
	view.setUint16(10, 1, true); // colour planes
	view.setUint16(12, 32, true); // bits per pixel
	view.setUint32(14, png.length, true);
	view.setUint32(18, offset, true);
	ico.set(png, offset);
	return ico;
}
