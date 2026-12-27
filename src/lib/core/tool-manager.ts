import { toEnumAnnotations, type EnumAnnotations } from '#lib/core/annotations.js';
import type {
	ListedTool,
	ModelContextLike,
	SpecRegisterOptions,
	SpecTool
} from '#lib/core/model-context.js';

/**
 * The newer shape of the draft: tools register on `window.toolManager` and
 * are listed through a `ToolSource`. This file adapts it to
 * `ModelContextLike`, so nothing else has to know which one the browser has.
 */
interface ManagerRegisterOptions {
	signal?: AbortSignal;
	exposedToOrigins?: string[];
}

interface ManagerTool extends ManagerRegisterOptions {
	name: string;
	execute: SpecTool['execute'];
	naturalLanguageProperties: {
		title?: string;
		description: string;
		inputSchema: object;
		outputSchema: object;
		annotations?: EnumAnnotations;
	};
}

interface ToolManagerLike {
	registerTool(tool: ManagerTool, options?: ManagerRegisterOptions): Promise<void>;
}

interface ExecutableTool extends ListedTool {
	execute(input?: object, options?: { signal?: AbortSignal }): Promise<unknown>;
}

interface ToolSourceLike extends EventTarget {
	readonly tools: readonly ExecutableTool[];
}

type ToolSourceConstructor = new (source: Window) => ToolSourceLike;

/** Names of the newer API, in one place. */
export const MANAGER_NAMES = {
	manager: 'toolManager',
	source: 'ToolSource',
	tool: 'Tool',
	execute: 'execute',
	change: 'change'
} as const;

// Both schemas are required here. These accept any object and any output.
const ANY_INPUT = { type: 'object' };
const ANY_OUTPUT = {};

function toManagerTool(tool: SpecTool): ManagerTool {
	const annotations = toEnumAnnotations(tool.annotations);
	return {
		name: tool.name,
		execute: tool.execute,
		naturalLanguageProperties: {
			...(tool.title !== undefined && { title: tool.title }),
			description: tool.description,
			inputSchema: tool.inputSchema ?? ANY_INPUT,
			outputSchema: tool.outputSchema ?? ANY_OUTPUT,
			...(annotations !== undefined && { annotations })
		}
	};
}

class ToolManagerContext extends EventTarget implements ModelContextLike {
	#manager: ToolManagerLike;
	#source: ToolSourceLike;

	constructor(manager: ToolManagerLike, Source: ToolSourceConstructor) {
		super();
		this.#manager = manager;
		// Starts empty and fills in a later task, so one source is kept for good.
		this.#source = new Source(window);
		this.#source.addEventListener(MANAGER_NAMES.change, () => {
			this.dispatchEvent(new Event('toolchange'));
		});
	}

	async registerTool(tool: SpecTool, options: SpecRegisterOptions = {}): Promise<void> {
		const { signal, exposedTo } = options;
		const shared: ManagerRegisterOptions = {
			...(signal && { signal }),
			...(exposedTo?.length && { exposedToOrigins: exposedTo })
		};
		// The draft reads these from the second argument, Chromium from the
		// first. Each ignores the other, so send both.
		await this.#manager.registerTool({ ...toManagerTool(tool), ...shared }, shared);
	}

	async getTools(): Promise<ListedTool[]> {
		return [...this.#source.tools];
	}

	async executeTool(
		tool: ListedTool,
		input: object = {},
		options: { signal?: AbortSignal } = {}
	): Promise<string> {
		const value = await (tool as ExecutableTool).execute(input, options);
		return JSON.stringify(value ?? null);
	}
}

const contexts = new WeakMap<ToolManagerLike, ModelContextLike>();

/**
 * The newer API as a model context, or `undefined` unless all of it is there.
 * Chrome 162 has `toolManager` and `ToolSource` behind a flag, but its source
 * lists nothing and its tools have no `execute()`; there the older API works.
 */
export function getToolManagerContext(): ModelContextLike | undefined {
	if (typeof window === 'undefined') return undefined;
	const holder = window as unknown as Record<string, unknown>;
	const manager = holder[MANAGER_NAMES.manager] as ToolManagerLike | undefined;
	const Source = holder[MANAGER_NAMES.source] as ToolSourceConstructor | undefined;
	const ToolClass = holder[MANAGER_NAMES.tool] as { prototype: object } | undefined;
	const canExecute = ToolClass !== undefined && MANAGER_NAMES.execute in ToolClass.prototype;
	if (!manager || typeof Source !== 'function' || !canExecute) return undefined;
	const known = contexts.get(manager);
	if (known) return known;
	const context = new ToolManagerContext(manager, Source);
	contexts.set(manager, context);
	return context;
}
