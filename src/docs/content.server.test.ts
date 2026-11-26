import { describe, expect, it } from 'vitest';
import { docSource, slugOf } from './content.server.js';
import { DOC_PAGES } from './features.js';

describe('docs sources', () => {
	it('reads the slug after the number prefix only', () => {
		expect(slugOf('/src/content/docs/04-kit.md')).toBe('kit');
		expect(slugOf('/src/content/docs/09-server-tools.md')).toBe('server-tools');
		expect(slugOf('/src/content/docs/kit.md')).toBeUndefined();
	});

	it('finds a markdown file for every docs page', () => {
		for (const doc of DOC_PAGES) expect(docSource(doc).length).toBeGreaterThan(0);
	});

	it('throws for a page with no file', () => {
		expect(() => docSource({ ...DOC_PAGES[0], slug: 'missing' })).toThrow('missing');
	});
});
