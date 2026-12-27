<script lang="ts">
	import Feature from '#docs/components/Feature.svelte';
	import HeadersDemo from '#docs/demos/HeadersDemo.svelte';
	import McpDemo from '#docs/demos/McpDemo.svelte';
</script>

<Feature id="F19" />

Adds `Origin-Trial` (for the Chrome and Edge origin trials) and `Permissions-Policy: tools=(self)` to HTML responses. An existing `tools` directive set by your app wins.

```ts
// hooks.server.ts
import { sequence } from '@sveltejs/kit/hooks';
import { WEBMCP_OT } from '$app/env/private';
import { webmcpHandle } from 'sveltekit-webmcp/server';

export const handle = sequence(webmcpHandle({ originTrialToken: WEBMCP_OT, allow: ['self'] }));
```

<HeadersDemo />

<Feature id="F20" />

The same tools for non-browser agents: a Streamable HTTP MCP endpoint at `/mcp` (JSON responses). Only tools marked `server: true` are listed. Each tool gets the request event, so your existing `handle` and `locals` decide access; pass `authorize` to guard the endpoint. Calls share the browser tools' validation, rate limits and result shape.

```ts
export const handle = sequence(
	auth,
	mcpHandle({
		tools: [
			serverTool({
				name: 'list_todos',
				description: 'List todos',
				readOnly: true,
				server: true,
				execute: (_input, event) => db.todos(event.locals.user)
			}),
			serverTool({
				name: 'search_todos',
				description: 'Search todos',
				input: searchTodosSchema,
				readOnly: true,
				server: true,
				execute: (input) => searchTodos(input) // a remote query works too
			})
		],
		authorize: ({ locals }) => !!locals.user
	})
);
```

Pass `resources` for read-only data and `prompts` for ready-made prompts. Each is advertised only when given, and both get the request event too.

```ts
mcpHandle({
	tools,
	resources: [
		{
			uri: 'docs://changelog',
			name: 'changelog',
			mimeType: 'text/markdown',
			read: () => readChangelog()
		}
	],
	prompts: [
		{
			name: 'triage_todos',
			description: 'Sort my open todos by urgency',
			arguments: [{ name: 'limit' }],
			get: ({ limit = '10' }) => `List my ${limit} most urgent open todos and say why.`
		}
	]
});
```

Lists are fixed when the handle is created, so they report `listChanged: false`.

A tool's `limit` is counted per `limitKey` (default: one count per tool) in `limitStore` (default: this process's memory). On serverless each instance has its own memory, so pass a shared store to make limits real:

```ts
import type { RateLimitStore } from 'sveltekit-webmcp/server';

// A fixed-window counter. One script, so a key never ends up without an expiry.
const HIT = `
	local count = redis.call('INCR', KEYS[1])
	if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
	return { count, redis.call('PTTL', KEYS[1]) }
`;

const redisLimits: RateLimitStore = {
	async hit(key, { calls, windowMs }) {
		// ioredis; other clients pass keys and arguments differently
		const [count, ttl] = (await redis.eval(HIT, 1, key, windowMs)) as [number, number];
		return count <= calls ? 0 : Math.max(ttl, 1);
	}
};

mcpHandle({ tools, limitStore: redisLimits, limitKey: ({ locals }) => locals.user?.id ?? 'anon' });
```

`onToolCall(call, event)` and `onError(error, toolName, event)` work like the browser hooks in `setWebMCP()`, with the request event added, so you can log who called what. `onError` also gets errors thrown by a resource, prompt or limit callback; the client only sees a JSON-RPC “Internal error”. Without the hook they go to the server log.

Request bodies over `maxBodyBytes` (default 1 MB) get a 413 before any parsing. Many adapters cap bodies already; this keeps the endpoint safe on any of them. A long call can watch `event.request.signal` to stop when the agent disconnects.

<McpDemo />
