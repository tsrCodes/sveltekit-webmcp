import { describe, expect, it } from 'vitest';
import { agentMarkdown, stripSvelte } from './agent-markdown.js';
import { DOC_PAGES } from './features.js';

const SOURCE = `<script lang="ts">
	import McpDemo from './McpDemo.svelte';
</script>

Intro text.

<Feature id="F1" />

Call \`tool()\` during init.

\`\`\`svelte
<script lang="ts">
	const x = 1;
</script>

<WebMCPDevtools />
\`\`\`

<McpDemo />
<ToolsDemos {demo} feature="F1" />



Outro.`;

describe('stripSvelte', () => {
	const out = stripSvelte(SOURCE);

	it('drops the component script and live demos', () => {
		expect(out).not.toContain('import McpDemo');
		expect(out).not.toContain('<McpDemo />');
		expect(out).not.toContain('<ToolsDemos');
	});

	it('turns feature tags into headings', () => {
		expect(out).toContain('## tool()');
		expect(out).not.toContain('<Feature');
	});

	it('keeps code blocks exactly, Svelte included', () => {
		expect(out).toContain(
			'```svelte\n<script lang="ts">\n\tconst x = 1;\n</script>\n\n<WebMCPDevtools />\n```'
		);
	});

	it('collapses runs of blank lines', () => {
		expect(out).not.toMatch(/\n{3,}/);
		expect(out.startsWith('Intro text.')).toBe(true);
		expect(out.endsWith('Outro.')).toBe(true);
	});

	it('puts tag-like feature titles in backticks', () => {
		expect(stripSvelte('<Feature id="F23" />')).toBe('## `<WebMCPDevtools />`');
	});

	it('fails loudly on an unknown feature id', () => {
		expect(() => stripSvelte('<Feature id="F999" />')).toThrow('Unknown feature F999');
	});
});

describe('agentMarkdown', () => {
	it('adds the title, description and a link to the web page', () => {
		const doc = DOC_PAGES[0];
		const out = agentMarkdown(doc, 'Body.');
		expect(out).toBe(
			`# ${doc.title}\n\n> ${doc.description}\n\nBody.\n\n---\n\nWeb page with live demos: https://sveltekit-webmcp.vercel.app/docs/${doc.slug}\n`
		);
	});
});
