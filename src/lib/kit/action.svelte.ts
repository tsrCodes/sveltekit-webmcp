import { applyAction, deserialize, type ActionResult } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { errorMessage, errorResult } from '#lib/core/result.js';
import type { InferSchemaOutput, ToolSchema } from '#lib/core/schema.js';
import {
	resolveOptions,
	tool,
	type MaybeGetter,
	type Tool,
	type ToolOptions
} from '#lib/tool.svelte.js';

/** Options for `actionTool()`. `execute` is provided for you. */
export interface ActionToolOptions<S extends ToolSchema | undefined> extends Omit<
	ToolOptions<S>,
	'execute'
> {
	/**
	 * The form action to post to, as you would write it in `<form action>`:
	 * `'?/subscribe'` on the current page, or `'/newsletter?/subscribe'`.
	 */
	action: string;
	/** Build the request body. Default: `toFormData()`, one field per input key. */
	toFormData?: (input: InferSchemaOutput<S>) => FormData;
	/**
	 * What happens to the page after the action answers. Default: the same as
	 * `use:enhance`: refresh data on success, set `page.form`, follow
	 * redirects. `false` leaves the page alone; a function handles it yourself.
	 */
	update?: boolean | ((result: ActionResult) => void | Promise<void>);
}

export const ACTION_MESSAGES = {
	submitted: 'Submitted',
	redirected: (location: string) => `Submitted, then redirected to ${location}`,
	failed: (status: number, details: string) =>
		`The action failed (${status}). Fix the input and try again:\n${details}`,
	threw: (status: number | undefined, message: string) =>
		`The action threw an error${status === undefined ? '' : ` (${status})`}: ${message}`,
	unreachable: (status: number) => `The action could not be reached (HTTP ${status})`
} as const;

function appendValue(data: FormData, key: string, value: unknown): void {
	if (value === null || value === undefined) return;
	if (value instanceof Blob) data.append(key, value);
	else if (typeof value === 'object') data.append(key, JSON.stringify(value));
	else data.append(key, String(value));
}

/**
 * Agent input as form fields: strings, numbers and booleans as text, arrays
 * as repeated fields, files as files, nested objects as JSON. `null` and
 * `undefined` are left out, like an empty optional field.
 */
export function toFormData(input: unknown): FormData {
	const data = new FormData();
	if (typeof input !== 'object' || input === null) return data;
	for (const [key, value] of Object.entries(input)) {
		const values: unknown[] = Array.isArray(value) ? value : [value];
		for (const item of values) appendValue(data, key, item);
	}
	return data;
}

function isActionResult(value: unknown): value is ActionResult {
	const type = (value as { type?: unknown } | null | undefined)?.type;
	return type === 'success' || type === 'failure' || type === 'redirect' || type === 'error';
}

/** Post like `use:enhance` does. `undefined` when the reply is not an action result. */
async function post(
	action: string,
	body: FormData,
	signal: AbortSignal
): Promise<{ status: number; result?: ActionResult }> {
	const response = await fetch(new URL(action, location.href), {
		method: 'POST',
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
		cache: 'no-store',
		body,
		signal
	});
	const text = await response.text();
	try {
		const result: unknown = deserialize(text);
		return { status: response.status, result: isActionResult(result) ? result : undefined };
	} catch {
		return { status: response.status };
	}
}

async function applyDefault(result: ActionResult): Promise<void> {
	if (result.type === 'error') return;
	if (result.type === 'redirect') {
		// Navigating unmounts the page and its tools; let the agent get its answer first.
		void applyAction(result);
		return;
	}
	if (result.type === 'success') await refreshAll();
	await applyAction(result);
}

async function runUpdate(
	update: ActionToolOptions<undefined>['update'],
	result: ActionResult
): Promise<void> {
	if (update === false) return;
	if (typeof update === 'function') await update(result);
	else await applyDefault(result);
}

function errorText(error: unknown): string {
	const message = (error as { message?: unknown } | null | undefined)?.message;
	return typeof message === 'string' ? message : errorMessage(error);
}

/** What the agent reads back for each kind of action result. */
function describeResult(result: ActionResult): unknown {
	switch (result.type) {
		case 'success':
			return result.data ?? ACTION_MESSAGES.submitted;
		case 'failure':
			return errorResult(ACTION_MESSAGES.failed(result.status, JSON.stringify(result.data ?? {})));
		case 'redirect':
			return ACTION_MESSAGES.redirected(result.location);
		case 'error':
			return errorResult(ACTION_MESSAGES.threw(result.status, errorText(result.error)));
	}
}

/**
 * Expose a classic SvelteKit form action (`export const actions` in
 * `+page.server.ts`) as a tool. The input is posted as form data, the same
 * way `use:enhance` posts it, and the agent gets the action's answer back:
 * returned data, `fail()` data to fix and retry, a redirect, or an error.
 * Consequential by default.
 *
 * ```ts
 * actionTool({ name: 'subscribe', description: 'Join the newsletter', action: '?/subscribe', input: schema });
 * ```
 */
export function actionTool<S extends ToolSchema | undefined>(
	options: MaybeGetter<ActionToolOptions<S>>
): Tool<S> {
	return tool<S>(() => {
		const { action, toFormData: buildBody, update, ...rest } = resolveOptions(options);
		return {
			consequential: true,
			...rest,
			execute: async (input, { signal }) => {
				const body = buildBody ? buildBody(input) : toFormData(input);
				const { status, result } = await post(action, body, signal);
				if (!result) return errorResult(ACTION_MESSAGES.unreachable(status));
				await runUpdate(update, result);
				return describeResult(result);
			}
		};
	});
}
