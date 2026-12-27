import { refreshSupport } from '#lib/support.svelte.js';

/** Where the fake reads `signal` and `exposedToOrigins`: the draft says options, Chromium says tool. */
export type OptionsPlacement = 'tool' | 'options';

interface RegistrationOptions {
	signal?: AbortSignal;
	exposedToOrigins?: string[];
}

interface LanguageProperties {
	title?: string;
	description: string;
	inputSchema: object;
	outputSchema: object;
	annotations?: Record<string, string>;
}

interface ManagerTool extends RegistrationOptions {
	name: string;
	naturalLanguageProperties: LanguageProperties;
	execute: (input: object, options: { signal: AbortSignal }) => unknown;
}

const HINT_VALUES: Record<string, string[]> = {
	effectHint: ['unknown', 'none', 'modifies', 'consequential'],
	outputTrustHint: ['unknown', 'trusted', 'untrusted'],
	audienceHint: ['unknown', 'user', 'developer']
};

function assertValid(tool: ManagerTool): void {
	const { inputSchema, outputSchema, annotations = {} } = tool.naturalLanguageProperties;
	if (typeof inputSchema !== 'object' || typeof outputSchema !== 'object') {
		throw new TypeError('inputSchema and outputSchema are required');
	}
	for (const [key, value] of Object.entries(annotations)) {
		if (!HINT_VALUES[key]?.includes(value)) throw new TypeError(`Bad annotation ${key}: ${value}`);
	}
}

/** Like the browser's `Tool`: every field is a prototype getter. */
class FakeTool {
	#tool: ManagerTool;
	constructor(tool: ManagerTool) {
		this.#tool = tool;
	}
	get name() {
		return this.#tool.name;
	}
	get title() {
		return this.#tool.naturalLanguageProperties.title ?? '';
	}
	get description() {
		return this.#tool.naturalLanguageProperties.description;
	}
	get inputSchema() {
		return this.#tool.naturalLanguageProperties.inputSchema;
	}
	get outputSchema() {
		return this.#tool.naturalLanguageProperties.outputSchema;
	}
	get annotations() {
		return this.#tool.naturalLanguageProperties.annotations ?? null;
	}
	get origin() {
		return location.origin;
	}
	async execute(input: object = {}, options: { signal?: AbortSignal } = {}): Promise<unknown> {
		const signal = options.signal ?? new AbortController().signal;
		const value = await this.#tool.execute(structuredClone(input), { signal });
		return value === undefined ? null : JSON.parse(JSON.stringify(value));
	}
}

/**
 * Install a strict fake of `window.toolManager` and `ToolSource`, written from
 * the draft: tool lists arrive in a later task, both schemas are required and
 * `execute()` resolves with a value, not a string.
 */
export function installFakeToolManager(placement: OptionsPlacement) {
	const tools = new Map<string, FakeTool>();
	const exposed = new Map<string, string[]>();
	const sources = new Set<FakeToolSource>();
	const publish = () => setTimeout(() => sources.forEach((source) => source.update()));

	class FakeToolSource extends EventTarget {
		tools: readonly FakeTool[] = Object.freeze([]);
		constructor(readonly source: Window) {
			super();
			sources.add(this);
			setTimeout(() => this.update());
		}
		update() {
			const next = [...tools.values()].sort((a, b) => a.name.localeCompare(b.name));
			if (next.length === this.tools.length && next.every((t, i) => t === this.tools[i])) return;
			this.tools = Object.freeze(next);
			this.dispatchEvent(new Event('change'));
		}
	}

	const toolManager = {
		async registerTool(tool: ManagerTool, options: RegistrationOptions = {}) {
			const { signal, exposedToOrigins = [] } = placement === 'tool' ? tool : options;
			assertValid(tool);
			if (tools.has(tool.name)) throw new DOMException('Duplicate name', 'InvalidStateError');
			const entry = new FakeTool(tool);
			tools.set(tool.name, entry);
			exposed.set(tool.name, exposedToOrigins);
			signal?.addEventListener('abort', () => {
				if (tools.get(tool.name) !== entry) return;
				tools.delete(tool.name);
				publish();
			});
			publish();
		}
	};

	Object.defineProperty(window, 'toolManager', { value: toolManager, configurable: true });
	Object.defineProperty(window, 'ToolSource', { value: FakeToolSource, configurable: true });
	Object.defineProperty(window, 'Tool', { value: FakeTool, configurable: true });
	refreshSupport();
	return {
		exposed,
		sourceCount: () => sources.size,
		names: () => [...tools.keys()],
		restore() {
			Reflect.deleteProperty(window, 'toolManager');
			Reflect.deleteProperty(window, 'ToolSource');
			Reflect.deleteProperty(window, 'Tool');
			refreshSupport();
		}
	};
}
