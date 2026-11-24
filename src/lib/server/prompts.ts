// Throws if this module is ever imported in the browser.
import '$app/server';
import type { RequestEvent } from '@sveltejs/kit';
import { RpcFailure, RPC_ERRORS, type RpcRequest } from '#lib/server/jsonrpc.js';

export interface PromptArgument {
	name: string;
	description?: string;
	required?: boolean;
}

export interface PromptMessage {
	role: 'user' | 'assistant';
	content: { type: 'text'; text: string };
}

/** A ready-made prompt an MCP client can offer its user, e.g. as a slash command. */
export interface ServerPrompt {
	name: string;
	title?: string;
	description?: string;
	arguments?: readonly PromptArgument[];
	/**
	 * Build the messages. A string becomes one user message. Runs on the
	 * server with the request event, so `locals` carries your auth.
	 */
	get: (
		args: Record<string, string>,
		event: RequestEvent
	) => string | PromptMessage[] | Promise<string | PromptMessage[]>;
}

function invalid(message: string): RpcFailure {
	return new RpcFailure({ ...RPC_ERRORS.invalidParams, message });
}

function listEntry(prompt: ServerPrompt) {
	return {
		name: prompt.name,
		...(prompt.title !== undefined && { title: prompt.title }),
		...(prompt.description !== undefined && { description: prompt.description }),
		...(prompt.arguments !== undefined && { arguments: prompt.arguments })
	};
}

function readArgs(prompt: ServerPrompt, raw: unknown): Record<string, string> {
	const given = typeof raw === 'object' && raw !== null ? Object.entries(raw) : [];
	const bad = given.find(([, value]) => typeof value !== 'string');
	if (bad) throw invalid(`Argument "${bad[0]}" must be a string`);
	const args = Object.fromEntries(given) as Record<string, string>;
	const missing = (prompt.arguments ?? []).find((arg) => arg.required && !(arg.name in args));
	if (missing) throw invalid(`Missing argument "${missing.name}"`);
	return args;
}

function toMessages(value: string | PromptMessage[]): PromptMessage[] {
	if (typeof value !== 'string') return value;
	return [{ role: 'user', content: { type: 'text', text: value } }];
}

/** Answers `prompts/list` and `prompts/get` for a fixed set of prompts. */
export function promptHandlers(prompts: readonly ServerPrompt[]) {
	const byName = new Map(prompts.map((prompt) => [prompt.name, prompt]));
	if (byName.size !== prompts.length) throw new TypeError('Prompt names must be unique');
	return {
		list: () => ({ prompts: prompts.map(listEntry) }),
		async get(params: RpcRequest['params'], event: RequestEvent) {
			const prompt = byName.get(String(params?.name));
			if (!prompt) throw invalid('Unknown prompt');
			const messages = toMessages(await prompt.get(readArgs(prompt, params?.arguments), event));
			return {
				...(prompt.description !== undefined && { description: prompt.description }),
				messages
			};
		}
	};
}
