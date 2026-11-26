// Turns a docs page's mdsvex source into plain markdown an agent can read:
// no component script, feature tags become headings, live demos are dropped.
// Code blocks are left exactly as written, even when they contain Svelte.
import { type DocPage, findFeature } from './features.js';
import { siteUrl } from './site.js';

const FENCE = /^\s*(`{3,}|~{3,})/;
const FEATURE_TAG = /^\s*<Feature\s+id="([^"]+)"\s*\/>\s*$/;
/** A whole line that is one self-closing component, like `<McpDemo />`. */
const COMPONENT_TAG = /^\s*<[A-Z][\w.]*(?:\s[^<>]*)?\/>\s*$/;
const SCRIPT_START = /^\s*<script[\s>]/;
const SCRIPT_END = /<\/script>\s*$/;

/** A title like `<WebMCPDevtools />` goes in backticks, or markdown reads it as HTML. */
function headingText(title: string): string {
	return /[<>]/.test(title) ? `\`${title}\`` : title;
}

function proseLine(line: string): string | undefined {
	const feature = FEATURE_TAG.exec(line);
	if (feature) return `## ${headingText(findFeature(feature[1]).title)}`;
	if (COMPONENT_TAG.test(line)) return undefined;
	return line;
}

/** The page body with Svelte-only parts removed. */
export function stripSvelte(source: string): string {
	const out: string[] = [];
	let fence: string | undefined;
	let inScript = false;
	for (const line of source.split('\n')) {
		const marker = FENCE.exec(line)?.[1];
		if (fence) {
			out.push(line);
			if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
			continue;
		}
		if (inScript) {
			inScript = !SCRIPT_END.test(line);
			continue;
		}
		if (marker) {
			fence = marker;
			out.push(line);
			continue;
		}
		if (SCRIPT_START.test(line)) {
			inScript = !SCRIPT_END.test(line);
			continue;
		}
		const kept = proseLine(line);
		if (kept !== undefined) out.push(kept);
	}
	return out
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** A docs page as standalone markdown, with its title and a link back to the web page. */
export function agentMarkdown(doc: DocPage, source: string): string {
	const pageUrl = siteUrl(`/docs/${doc.slug}`);
	return (
		[
			`# ${doc.title}`,
			`> ${doc.description}`,
			stripSvelte(source),
			`---\n\nWeb page with live demos: ${pageUrl}`
		].join('\n\n') + '\n'
	);
}
