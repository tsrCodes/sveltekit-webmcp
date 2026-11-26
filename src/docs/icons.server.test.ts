import { describe, expect, it } from 'vitest';
import { pngToIco, renderIcon } from './icons.server.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe('icons', () => {
	it('draws the favicon as a PNG', () => {
		expect([...renderIcon(32).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
	});

	it('wraps a PNG in a one-image ICO', () => {
		const png = renderIcon(32);
		const ico = pngToIco(png, 32);
		const view = new DataView(ico.buffer);
		expect(view.getUint16(2, true)).toBe(1);
		expect(view.getUint16(4, true)).toBe(1);
		expect(ico[6]).toBe(32);
		expect(view.getUint32(14, true)).toBe(png.length);
		expect(view.getUint32(18, true)).toBe(22);
		expect([...ico.subarray(22, 26)]).toEqual(PNG_SIGNATURE);
	});

	it('writes 256 px as 0, as the format requires', () => {
		expect(pngToIco(new Uint8Array(4), 256)[6]).toBe(0);
	});

	it('rejects sizes an ICO cannot hold', () => {
		expect(() => pngToIco(new Uint8Array(4), 300)).toThrow(RangeError);
		expect(() => pngToIco(new Uint8Array(4), 0)).toThrow(RangeError);
	});
});

describe('icon padding', () => {
	it('draws a padded icon at the same pixel size', () => {
		const plain = renderIcon(64);
		const padded = renderIcon(64, { padding: 0.2, background: '#ffffff' });
		const width = (png: Uint8Array) => new DataView(png.buffer).getUint32(16);
		expect(width(padded)).toBe(64);
		expect(width(plain)).toBe(64);
		expect(padded).not.toEqual(plain);
	});
});
