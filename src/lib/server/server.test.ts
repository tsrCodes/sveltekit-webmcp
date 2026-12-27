import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import * as z from 'zod';
import {
	mcpHandle,
	memoryLimitStore,
	serverTool,
	toolsPolicy,
	webmcpHandle
} from '#lib/server/index.js';

type HandleInput = Parameters<ReturnType<typeof webmcpHandle>>[0];

function event(url: string, init: RequestInit = {}): RequestEvent {
	const request = new Request(url, init);
	return { request, url: new URL(url), locals: {} } as unknown as RequestEvent;
}

function run(
	handle: ReturnType<typeof webmcpHandle>,
	e: RequestEvent,
	response = new Response('<html></html>', { headers: { 'content-type': 'text/html' } })
) {
	const resolve = vi.fn(async () => response);
	return { result: handle({ event: e, resolve } as unknown as HandleInput), resolve };
}

describe('webmcpHandle', () => {
	it('builds the tools policy', () => {
		expect(toolsPolicy()).toBe('tools=(self)');
		expect(toolsPolicy(['self', 'https://a.example/x'])).toBe('tools=(self "https://a.example")');
		expect(toolsPolicy([])).toBe('tools=()');
		expect(toolsPolicy(['*'])).toBe('tools=*');
	});

	it('adds headers to HTML responses only', async () => {
		const handle = webmcpHandle({ originTrialToken: ['one', 'two'] });
		const html = await run(handle, event('https://site.test/')).result;
		expect(html.headers.get('permissions-policy')).toBe('tools=(self)');
		expect(html.headers.get('origin-trial')).toBe('one, two');
		const json = await run(
			handle,
			event('https://site.test/api'),
			new Response('{}', { headers: { 'content-type': 'application/json' } })
		).result;
		expect(json.headers.get('permissions-policy')).toBeNull();
	});

	it('merges with an existing policy and keeps an existing tools directive', async () => {
		const handle = webmcpHandle();
		const merged = await run(
			handle,
			event('https://site.test/'),
			new Response('', {
				headers: { 'content-type': 'text/html', 'permissions-policy': 'camera=()' }
			})
		).result;
		expect(merged.headers.get('permissions-policy')).toBe('camera=(), tools=(self)');
		const kept = await run(
			handle,
			event('https://site.test/'),
			new Response('', {
				headers: { 'content-type': 'text/html', 'permissions-policy': 'tools=()' }
			})
		).result;
		expect(kept.headers.get('permissions-policy')).toBe('tools=()');
	});

	it('copies responses with immutable headers', async () => {
		const response = Response.redirect('https://site.test/next', 302);
		Object.defineProperty(response.headers, 'get', {
			value: (name: string) => (name === 'content-type' ? 'text/html' : null)
		});
		const result = await run(webmcpHandle(), event('https://site.test/'), response).result;
		expect(result.headers.get('permissions-policy')).toBe('tools=(self)');
	});
});

const echo = serverTool({
	name: 'echo',
	description: 'Echo text',
	input: z.object({ text: z.string() }),
	readOnly: true,
	server: true,
	execute: ({ text }, e) => `${text} from ${e.url.pathname}`
});

const hidden = serverTool({
	name: 'hidden',
	description: 'Not served',
	server: false,
	execute: () => 1
});

function rpc(handle: ReturnType<typeof mcpHandle>, body: unknown, init: RequestInit = {}) {
	const e = event('https://site.test/mcp', {
		method: 'POST',
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...init
	});
	return run(handle, e).result;
}

describe('mcpHandle', () => {
	const handle = mcpHandle({ tools: [echo, hidden] });

	it('passes other paths through', async () => {
		const { result, resolve } = run(handle, event('https://site.test/'));
		await result;
		expect(resolve).toHaveBeenCalled();
	});

	it('initializes with a negotiated protocol version', async () => {
		const response = await rpc(handle, {
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: { protocolVersion: '2025-06-18' }
		});
		const body = await response.json();
		expect(body.result.protocolVersion).toBe('2025-06-18');
		expect(body.result.capabilities).toEqual({ tools: { listChanged: false } });
		const fallback = await (
			await rpc(handle, {
				jsonrpc: '2.0',
				id: 2,
				method: 'initialize',
				params: { protocolVersion: 'x' }
			})
		).json();
		expect(fallback.result.protocolVersion).toBe('2025-11-25');
	});

	it('lists only tools marked server: true', async () => {
		const body = await (await rpc(handle, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json();
		expect(body.result.tools).toHaveLength(1);
		expect(body.result.tools[0]).toMatchObject({
			name: 'echo',
			inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
			annotations: { readOnlyHint: true }
		});
	});

	it('calls tools with validation and the request event', async () => {
		const ok = await (
			await rpc(handle, {
				jsonrpc: '2.0',
				id: 'a',
				method: 'tools/call',
				params: { name: 'echo', arguments: { text: 'hi' } }
			})
		).json();
		expect(ok).toEqual({
			jsonrpc: '2.0',
			id: 'a',
			result: { content: [{ type: 'text', text: 'hi from /mcp' }] }
		});
		const bad = await (
			await rpc(handle, {
				jsonrpc: '2.0',
				id: 'b',
				method: 'tools/call',
				params: { name: 'echo', arguments: { text: 1 } }
			})
		).json();
		expect(bad.result.isError).toBe(true);
		const unknown = await (
			await rpc(handle, {
				jsonrpc: '2.0',
				id: 'c',
				method: 'tools/call',
				params: { name: 'hidden' }
			})
		).json();
		expect(unknown.error.code).toBe(-32602);
	});

	it('answers ping, notifications and unknown methods', async () => {
		expect(
			(await (await rpc(handle, { jsonrpc: '2.0', id: 1, method: 'ping' })).json()).result
		).toEqual({});
		expect(
			(await rpc(handle, { jsonrpc: '2.0', method: 'notifications/initialized' })).status
		).toBe(202);
		const missing = await (await rpc(handle, { jsonrpc: '2.0', id: 1, method: 'nope' })).json();
		expect(missing.error.code).toBe(-32601);
	});

	it('rejects bad requests', async () => {
		expect((await rpc(handle, 'not json')).status).toBe(400);
		expect((await rpc(handle, [{ jsonrpc: '2.0', id: 1, method: 'ping' }])).status).toBe(400);
		expect((await rpc(handle, { jsonrpc: '1.0', id: 1, method: 'ping' })).status).toBe(400);
		expect((await rpc(handle, { jsonrpc: '2.0', id: {}, method: 'ping' })).status).toBe(400);
		expect((await rpc(handle, { jsonrpc: '2.0', id: 1, method: 'ping', params: 3 })).status).toBe(
			400
		);
		const get = await run(handle, event('https://site.test/mcp')).result;
		expect(get.status).toBe(405);
	});

	it('refuses bodies over maxBodyBytes', async () => {
		const small = mcpHandle({ tools: [echo], maxBodyBytes: 64 });
		const big = JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'ping',
			params: { pad: 'x'.repeat(100) }
		});
		const declared = await rpc(small, big, {
			headers: { 'content-length': String(big.length) }
		});
		expect(declared.status).toBe(413);

		const bytes = new TextEncoder().encode(big);
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(bytes.slice(0, 40));
				controller.enqueue(bytes.slice(40));
				controller.close();
			}
		});
		const streamed = await rpc(small, undefined, {
			body: stream,
			duplex: 'half'
		} as RequestInit);
		expect(streamed.status).toBe(413);

		const ok = await rpc(small, { jsonrpc: '2.0', id: 1, method: 'ping' });
		expect(ok.status).toBe(200);
		expect(() => mcpHandle({ tools: [], maxBodyBytes: 0 })).toThrow(RangeError);
	});

	it('serves resources and prompts only when given', async () => {
		// Spans several encoder chunks and ends on a partial 3-byte group
		const bigBlob = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
		const full = mcpHandle({
			tools: [echo],
			resources: [
				{ uri: 'docs://a', name: 'a', title: 'A', read: (e) => `text at ${e.url.pathname}` },
				{
					uri: 'docs://logo',
					name: 'logo',
					mimeType: 'image/png',
					read: () => ({ blob: new Uint8Array([104, 105]) })
				},
				{ uri: 'docs://big', name: 'big', read: () => ({ blob: bigBlob }) }
			],
			prompts: [
				{
					name: 'summarise',
					description: 'Summarise a page',
					arguments: [{ name: 'page', required: true }],
					get: ({ page }) => `Summarise ${page}`
				}
			]
		});
		const call = async (method: string, params?: object) =>
			(await rpc(full, { jsonrpc: '2.0', id: 1, method, params })).json();

		const init = await call('initialize');
		expect(init.result.capabilities).toEqual({
			tools: { listChanged: false },
			resources: { listChanged: false },
			prompts: { listChanged: false }
		});
		expect((await call('resources/list')).result.resources[0]).toEqual({
			uri: 'docs://a',
			name: 'a',
			title: 'A'
		});
		expect((await call('resources/read', { uri: 'docs://a' })).result.contents).toEqual([
			{ uri: 'docs://a', mimeType: 'text/plain', text: 'text at /mcp' }
		]);
		expect((await call('resources/read', { uri: 'docs://logo' })).result.contents[0]).toEqual({
			uri: 'docs://logo',
			mimeType: 'image/png',
			blob: 'aGk='
		});
		const native = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toBase64');
		Reflect.deleteProperty(Uint8Array.prototype, 'toBase64');
		try {
			expect((await call('resources/read', { uri: 'docs://logo' })).result.contents[0].blob).toBe(
				'aGk='
			);
			expect((await call('resources/read', { uri: 'docs://big' })).result.contents[0].blob).toBe(
				Buffer.from(bigBlob).toString('base64')
			);
		} finally {
			if (native) Object.defineProperty(Uint8Array.prototype, 'toBase64', native);
		}
		expect((await call('resources/read', { uri: 'docs://nope' })).error.code).toBe(-32002);
		expect((await call('resources/read')).error.code).toBe(-32602);

		expect((await call('prompts/list')).result.prompts[0].name).toBe('summarise');
		const got = await call('prompts/get', { name: 'summarise', arguments: { page: '/docs' } });
		expect(got.result).toEqual({
			description: 'Summarise a page',
			messages: [{ role: 'user', content: { type: 'text', text: 'Summarise /docs' } }]
		});
		expect((await call('prompts/get', { name: 'summarise' })).error.code).toBe(-32602);
		expect(
			(await call('prompts/get', { name: 'summarise', arguments: { page: 1 } })).error.code
		).toBe(-32602);
		expect((await call('prompts/get', { name: 'nope' })).error.code).toBe(-32602);

		const bare = await (
			await rpc(handle, { jsonrpc: '2.0', id: 1, method: 'resources/list' })
		).json();
		expect(bare.error.code).toBe(-32601);
		expect(() =>
			mcpHandle({
				tools: [],
				prompts: [
					{ name: 'x', get: () => '' },
					{ name: 'x', get: () => '' }
				]
			})
		).toThrow(TypeError);
		expect(() =>
			mcpHandle({
				tools: [],
				resources: [
					{ uri: 'a', name: 'a', read: () => '' },
					{ uri: 'a', name: 'b', read: () => '' }
				]
			})
		).toThrow(TypeError);
	});

	it('counts limits per key in a pluggable store', async () => {
		const hits: string[] = [];
		const shared = memoryLimitStore();
		const store = {
			hit: async (key: string, limit: { calls: number; windowMs: number }) => {
				hits.push(key);
				return shared.hit(key, limit);
			}
		};
		const perUser = mcpHandle({
			tools: [{ ...echo, limit: { calls: 1, per: '1m' } } as never],
			limitStore: store,
			limitKey: (e) => e.request.headers.get('x-user') ?? 'anon'
		});
		const call = {
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name: 'echo', arguments: { text: 'a' } }
		};
		const as = async (user: string) =>
			(await (await rpc(perUser, call, { headers: { 'x-user': user } })).json()).result;
		expect((await as('ann')).isError).toBeUndefined();
		expect((await as('bob')).isError).toBeUndefined();
		expect((await as('ann')).content[0].text).toMatch(/^Rate limited\. Try again in 60s/);
		expect(hits).toEqual(['echo:ann', 'echo:bob', 'echo:ann']);
		expect(() =>
			mcpHandle({ tools: [{ ...echo, limit: { calls: 0, per: '1m' } } as never] })
		).toThrow(RangeError);
	});

	it('answers with an internal error when a callback throws', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const boom = () => {
			throw new Error('db password is hunter2');
		};
		const options = {
			tools: [echo],
			resources: [{ uri: 'docs://a', name: 'a', read: boom }],
			prompts: [{ name: 'p', get: async () => boom() }]
		};
		const failures: string[] = [];
		const hooked = mcpHandle({
			...options,
			onError: (error, name) => void failures.push(`${name}:${error.message}`)
		});
		const ask = async (handle: typeof hooked, method: string, params: object) => {
			const response = await rpc(handle, { jsonrpc: '2.0', id: 7, method, params });
			expect(response.status).toBe(200);
			return response.json();
		};
		const internal = { jsonrpc: '2.0', id: 7, error: { code: -32603, message: 'Internal error' } };
		expect(await ask(hooked, 'prompts/get', { name: 'p' })).toEqual(internal);
		expect(await ask(hooked, 'resources/read', { uri: 'docs://a' })).toEqual(internal);
		expect(failures).toEqual(['p:db password is hunter2', 'docs://a:db password is hunter2']);
		expect(log).not.toHaveBeenCalled();
		// Without a hook the error still reaches the server log.
		expect(await ask(mcpHandle(options), 'prompts/get', { name: 'p' })).toEqual(internal);
		expect(log).toHaveBeenCalledTimes(1);
		log.mockRestore();
	});

	it('hides limit store failures from clients and does not run the tool', async () => {
		const execute = vi.fn(() => 'ran');
		const failures: string[] = [];
		const handle = mcpHandle({
			tools: [
				serverTool({
					name: 'limited',
					description: 'Limited',
					server: true,
					limit: { calls: 1, per: '1m' },
					execute
				})
			],
			limitStore: { hit: () => Promise.reject(new Error('redis://secret down')) },
			onError: (error, name) => void failures.push(`${name}:${error.message}`)
		});
		const response = await rpc(handle, {
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name: 'limited' }
		});
		expect((await response.json()).error).toEqual({ code: -32603, message: 'Internal error' });
		expect(failures).toEqual(['limited:redis://secret down']);
		expect(execute).not.toHaveBeenCalled();
	});

	it('reports calls and errors to hooks without changing results', async () => {
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		const calls: string[] = [];
		const failures: string[] = [];
		const hooked = mcpHandle({
			tools: [echo],
			onToolCall: (call, e) => {
				calls.push(`${call.toolName}@${e.url.pathname}:${call.result.isError ? 'error' : 'ok'}`);
				throw new Error('logger down');
			},
			onError: (error, name) => {
				failures.push(`${name}:${error.message.split('\n')[0]}`);
			}
		});
		const call = async (args: object) => {
			const response = await rpc(hooked, {
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: { name: 'echo', arguments: args }
			});
			return response.json();
		};
		expect((await call({ text: 'hi' })).result.content[0].text).toBe('hi from /mcp');
		expect((await call({ text: 1 })).result.isError).toBe(true);
		expect(calls).toEqual(['echo@/mcp:ok', 'echo@/mcp:error']);
		expect(failures).toEqual(['echo:Invalid input:']);
		expect(errors).toHaveBeenCalledTimes(2);
		errors.mockRestore();
	});

	it('checks origin and authorization', async () => {
		const guarded = mcpHandle({
			tools: [echo],
			authorize: (e) => e.request.headers.get('authorization') === 'Bearer ok',
			allowedOrigins: ['https://agent.test']
		});
		const body = { jsonrpc: '2.0', id: 1, method: 'ping' };
		expect((await rpc(guarded, body, { headers: { origin: 'https://evil.test' } })).status).toBe(
			403
		);
		expect((await rpc(guarded, body)).status).toBe(401);
		const allowed = await rpc(guarded, body, {
			headers: { origin: 'https://agent.test', authorization: 'Bearer ok' }
		});
		expect(allowed.status).toBe(200);
	});

	it('rate limits per tool and rejects bad names at setup', async () => {
		const limited = mcpHandle({
			tools: [{ ...echo, limit: { calls: 1, per: '1m' } } as never]
		});
		const call = {
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name: 'echo', arguments: { text: 'a' } }
		};
		await rpc(limited, call);
		const second = await (await rpc(limited, call)).json();
		expect(second.result.content[0].text).toMatch(/^Rate limited/);
		expect(() => mcpHandle({ tools: [{ ...echo, name: 'bad name' } as never] })).toThrow(TypeError);
	});
});
