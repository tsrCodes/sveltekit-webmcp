import type { DocPage } from './features.js';

// Raw mdsvex source of every docs page, read at build time.
const SOURCES = import.meta.glob<string>('/src/content/docs/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});

/** `/src/content/docs/04-kit.md` → `kit`. Only the `NN-` prefix is dropped, so `server-tools` never passes for `tools`. */
export function slugOf(path: string): string | undefined {
	return /\/\d+-([^/]+)\.md$/.exec(path)?.[1];
}

/** The markdown source of a docs page. Throws if the file is missing, so the build fails. */
export function docSource(doc: DocPage): string {
	const key = Object.keys(SOURCES).find((path) => slugOf(path) === doc.slug);
	if (!key) throw new Error(`No markdown file for docs page ${doc.slug}`);
	return SOURCES[key];
}
