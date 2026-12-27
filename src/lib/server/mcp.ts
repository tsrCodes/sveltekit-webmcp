// Throws if this module is ever imported in the browser.
import '$app/server';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import type { ToolCallRecord } from '#lib/activity.svelte.js';
import type { ToolHints } from '#lib/core/annotations.js';
import { runHook } from '#lib/core/dev.js';
import {
	memoryLimitStore,
	resolveLimit,
	type RateLimit,
	type RateLimitStore
} from '#lib/core/limit.js';
import { assertToolName } from '#lib/core/register.js';
import { runTool } from '#lib/core/run.js';
import { toJsonSchema, type InferSchemaOutput, type ToolSchema } from '#lib/core/schema.js';
import {
	asRequest,
	BodyTooLarge,
	readJson,
	RPC_ERRORS,
	rpcError,
	rpcResult,
	RpcFailure,
	type RpcRequest
} from '#lib/server/jsonrpc.js';
import { promptHandlers, type ServerPrompt } from '#lib/server/prompts.js';
import { resourceHandlers, type ServerResource } from '#lib/server/resources.js';

/** A tool served to non-browser agents over MCP. */
export interface ServerTool<
	S extends ToolSchema | undefined = ToolSchema | undefined
> extends ToolHints {
	name: string;
	title?: string;
	description: string;
	input?: S;
	output?: ToolSchema;
	/** Must be `true` for the tool to be served. Nothing is exposed by accident. */
	server: boolean;
	/** Rate limit, counted per `limitKey` in the handle's `limitStore`. */
	limit?: RateLimit;
	/** Runs on the server with the request event, so `locals` carries your auth. */
	execute: (input: InferSchemaOutput<S>, event: RequestEvent) => unknown;
}

/** A server tool of any input type, as accepted by `mcpHandle()`. */
export type AnyServerTool = Omit<ServerTool, 'input' | 'execute'> & {
	input?: ToolSchema;
	execute: (input: never, event: RequestEvent) => unknown;
};

/** Define a server tool with the input type inferred from its schema. */
export function serverTool<S extends ToolSchema | undefined = undefined>(
	tool: ServerTool<S>
): ServerTool<S> {
	return tool;
}

export interface McpHandleOptions {
	/** Endpoint path. Default `/mcp`. */
	path?: string;
	tools: readonly AnyServerTool[];
	/** Read-only data clients can list and fetch. Advertised only when given. */
	resources?: readonly ServerResource[];
	/** Ready-made prompts clients can offer their user. Advertised only when given. */
	prompts?: readonly ServerPrompt[];
	/** Decide who may call the endpoint, e.g. `({ locals }) => !!locals.user`. Default: everyone. */
	authorize?: (event: RequestEvent) => boolean | Promise<boolean>;
	/** Extra origins allowed to call from a browser. Same-origin is always allowed. */
	allowedOrigins?: readonly string[];
	/** Reported to clients in `serverInfo`. */
	name?: string;
	version?: string;
	instructions?: string;
	/**
	 * Largest request body accepted, in bytes. Bigger requests get a 413
	 * before any parsing. Default 1 MB.
	 */
	maxBodyBytes?: number;
	/**
	 * Where tool rate limits are counted. Default: this process's memory,
	 * which on serverless means each instance counts on its own. Pass a
	 * shared store to hold limits across instances.
	 */
	limitStore?: RateLimitStore;
	/**
	 * Who a call counts against, e.g. `({ locals }) => locals.user?.id ?? 'anon'`.
	 * Default: one shared count per tool.
	 */
	limitKey?: (event: RequestEvent) => string | Promise<string>;
	/** Called after every tool call, failed or not. Use it for logging and metrics. */
	onToolCall?: (call: ToolCallRecord, event: RequestEvent) => void | Promise<void>;
	/**
	 * Called when a tool call ends in an error result, or when a resource,
	 * prompt or limit callback throws. `name` is the tool or prompt name, or
	 * the resource URI. Clients only see "Internal error" for a throw.
	 */
	onError?: (error: Error, name: string, event: RequestEvent) => void | Promise<void>;
}

const DEFAULT_MAX_BODY_BYTES = 1_000_000;

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

interface Entry {
	tool: AnyServerTool;
	limit?: { calls: number; windowMs: number };
}

interface CallContext {
	store: RateLimitStore;
	key: (event: RequestEvent) => string | Promise<string>;
	hooks: Pick<McpHandleOptions, 'onToolCall' | 'onError'>;
}

function gateFor(entry: Entry, limits: CallContext, event: RequestEvent) {
	const { limit } = entry;
	if (!limit) return undefined;
	return async () => limits.store.hit(`${entry.tool.name}:${await limits.key(event)}`, limit);
}

function mcpAnnotations(tool: AnyServerTool) {
	const annotations = {
		...(tool.title !== undefined && { title: tool.title }),
		...(tool.readOnly && { readOnlyHint: true }),
		...(tool.consequential && { destructiveHint: true }),
		...(tool.untrusted && { openWorldHint: true })
	};
	return Object.keys(annotations).length > 0 ? annotations : undefined;
}

function listEntry(tool: AnyServerTool) {
	const schema = toJsonSchema(tool.input) ?? {};
	const outputSchema = toJsonSchema(tool.output, 'output');
	const annotations = mcpAnnotations(tool);
	return {
		name: tool.name,
		...(tool.title !== undefined && { title: tool.title }),
		description: tool.description,
		inputSchema: { type: 'object', properties: {}, ...schema },
		...(outputSchema !== undefined && { outputSchema }),
		...(annotations !== undefined && { annotations })
	};
}

function negotiate(requested: unknown): string {
	return typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
		? requested
		: SUPPORTED_PROTOCOL_VERSIONS[0];
}

function originAllowed(event: RequestEvent, allowed: readonly string[]): boolean {
	const origin = event.request.headers.get('origin');
	return !origin || origin === event.url.origin || allowed.includes(origin);
}

async function callTool(
	entry: Entry | undefined,
	params: RpcRequest['params'],
	event: RequestEvent,
	context: CallContext
) {
	if (!entry) throw new RpcFailure({ ...RPC_ERRORS.invalidParams, message: 'Unknown tool' });
	const { tool } = entry;
	const execute = tool.execute as (input: unknown, event: RequestEvent) => unknown;
	const input = params?.arguments ?? {};
	const startedAt = Date.now();
	const gate = gateFor(entry, context, event);
	let gateFailure: { error: unknown } | undefined;
	const result = await runTool(
		{
			name: tool.name,
			description: tool.description,
			input: tool.input,
			output: tool.output,
			hints: tool,
			gate:
				gate &&
				(async () => {
					try {
						return await gate();
					} catch (error) {
						gateFailure = { error };
						throw error;
					}
				}),
			// The agent's own client asks the user; the app's authorize() guards access.
			confirm: () => true,
			execute: (value: unknown) => execute(value, event)
		},
		input,
		event.request.signal
	);
	// A broken limit store is our fault, not the tool's; keep its message private.
	if (gateFailure) throw gateFailure.error;
	const { onToolCall, onError } = context.hooks;
	const call = {
		toolName: tool.name,
		input,
		result,
		startedAt,
		durationMs: Date.now() - startedAt
	};
	runHook('onToolCall', () => onToolCall?.(call, event));
	if (result.isError) {
		const error = new Error(result.content[0]?.text ?? 'Tool failed');
		runHook('onError', () => onError?.(error, tool.name, event));
	}
	return result;
}

/** Report an unexpected throw to the app: the `onError` hook, else the server log. */
function reportFailure(
	thrown: unknown,
	{ method, params }: RpcRequest,
	event: RequestEvent,
	onError: McpHandleOptions['onError']
): void {
	if (!onError) {
		console.error(`[sveltekit-webmcp] ${method} failed`, thrown);
		return;
	}
	const error = thrown instanceof Error ? thrown : new Error(String(thrown));
	const name = String(params?.name ?? params?.uri ?? method);
	runHook('onError', () => onError(error, name, event));
}

/**
 * Serve server tools to non-browser agents over MCP Streamable HTTP
 * (JSON responses, no SSE). Only tools marked `server: true` are listed.
 *
 * ```ts
 * export const handle = sequence(auth, mcpHandle({ tools: [getPostsTool], authorize: ({ locals }) => !!locals.user }));
 * ```
 */
export function mcpHandle(options: McpHandleOptions): Handle {
	const path = options.path ?? '/mcp';
	const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
	if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1) {
		throw new RangeError(`maxBodyBytes must be a positive integer, got ${maxBodyBytes}`);
	}
	const served = options.tools.filter((tool) => tool.server === true);
	served.forEach((tool) => assertToolName(tool.name));
	const entries = new Map<string, Entry>(
		served.map((tool) => [
			tool.name,
			{
				tool,
				limit: tool.limit && resolveLimit(tool.limit)
			}
		])
	);
	const context: CallContext = {
		store: options.limitStore ?? memoryLimitStore(),
		key: options.limitKey ?? (() => 'all'),
		hooks: { onToolCall: options.onToolCall, onError: options.onError }
	};
	const serverInfo = {
		name: options.name ?? 'sveltekit-webmcp',
		version: options.version ?? '1.0.0'
	};

	const resources = options.resources && resourceHandlers(options.resources);
	const prompts = options.prompts && promptHandlers(options.prompts);
	// Lists are fixed at setup and there is no stream to push changes on.
	const capabilities = {
		tools: { listChanged: false },
		...(resources && { resources: { listChanged: false } }),
		...(prompts && { prompts: { listChanged: false } })
	};

	const dispatch = async (request: RpcRequest, event: RequestEvent): Promise<unknown> => {
		const { method, params } = request;
		switch (method) {
			case 'initialize':
				return {
					protocolVersion: negotiate(params?.protocolVersion),
					capabilities,
					serverInfo,
					...(options.instructions && { instructions: options.instructions })
				};
			case 'ping':
				return {};
			case 'tools/list':
				return { tools: served.map(listEntry) };
			case 'tools/call':
				return callTool(entries.get(String(params?.name)), params, event, context);
		}
		if (resources && method === 'resources/list') return resources.list();
		if (resources && method === 'resources/read') return resources.read(params, event);
		if (prompts && method === 'prompts/list') return prompts.list();
		if (prompts && method === 'prompts/get') return prompts.get(params, event);
		throw new RpcFailure(RPC_ERRORS.methodNotFound);
	};

	return async ({ event, resolve }) => {
		if (event.url.pathname !== path) return resolve(event);
		if (event.request.method !== 'POST') {
			return new Response(null, { status: 405, headers: { allow: 'POST' } });
		}
		if (!originAllowed(event, options.allowedOrigins ?? [])) {
			return new Response('Forbidden origin', { status: 403 });
		}
		if (options.authorize && !(await options.authorize(event))) {
			return new Response('Unauthorized', { status: 401 });
		}
		let body: unknown;
		try {
			body = await readJson(event.request, maxBodyBytes);
		} catch (error) {
			if (error instanceof BodyTooLarge) {
				return new Response('Payload Too Large', { status: 413 });
			}
			return rpcError(null, RPC_ERRORS.parse, 400);
		}
		const request = asRequest(body);
		if (!request) return rpcError(null, RPC_ERRORS.invalidRequest, 400);
		if (request.id === undefined || request.id === null) return new Response(null, { status: 202 });
		try {
			return rpcResult(request.id, await dispatch(request, event));
		} catch (error) {
			if (error instanceof RpcFailure) return rpcError(request.id, error.error);
			reportFailure(error, request, event, options.onError);
			return rpcError(request.id, RPC_ERRORS.internal);
		}
	};
}
