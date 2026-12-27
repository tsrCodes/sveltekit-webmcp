# Changelog

All notable changes to this package. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## 0.2.0 - 2026-12-28

### Added

- Support for the newer draft API, `window.toolManager` and `ToolSource`, next to
  `document.modelContext`. The package picks the one the browser fully supports; app code stays
  the same. No stable browser ships all of the newer API yet, so it is tested against a fake.
- `actionTool()` in `sveltekit-webmcp/kit` exposes a classic form action from
  `+page.server.ts` as a tool. Input is posted as form data like `use:enhance`; the agent gets
  the returned data, `fail()` data to fix and retry, the redirect, or the error. `toFormData()`
  is exported for custom bodies.
- `mcpHandle()` serves MCP `resources` and `prompts`. Each is advertised only when given.
- `mcpHandle()` takes `limitStore` and `limitKey`, so tool rate limits can be counted per user
  in a shared store (Redis, a KV) and hold across serverless instances. `memoryLimitStore()` is
  the default.
- `onToolCall` hook in `setWebMCP()` and in `mcpHandle()`, plus `onError` in `mcpHandle()`, for
  logging and metrics. A hook that throws is logged and never changes the tool result.
- `mcpHandle()` answers unexpected callback errors with a JSON-RPC "Internal error" and reports
  the real error to `onError`, or to the server log without a hook.
- `examples/mcp-client.js`, a plain-HTTP MCP client to try any `/mcp` endpoint.

### Changed

- The optional `@w3c/webmcp-polyfill` peer accepts 0.2 as well as 0.1.

### Security

- `mcpHandle()` rejects request bodies over `maxBodyBytes` (default 1 MB) with a 413, checking
  both `content-length` and the bytes actually read.

## 0.1.1 - 2026-11-23

### Changed

- New logo and brand colour for the docs site and README.

## 0.1.0 - 2026-11-23

First release.

### Added

- `tool()` and `attachTool()` register WebMCP tools from components, with reactive options,
  `enabled`, run state, result normalising, annotations, confirmation, rate limits and error
  surfacing.
- `setWebMCP()` app config through `createContext`, polyfill loading and late injection.
- `registeredTools`, `isSupported` and `toolActivity` readouts.
- `sveltekit-webmcp/kit`: `commandTool`, `queryTool`, `formTool`, `navigateTool`,
  `pageContextTool` and `searchTool` over SvelteKit remote functions and routing.
- `sveltekit-webmcp/server`: `webmcpHandle()` response headers and `mcpHandle()` for
  non-browser agents.
- `<WebMCPDevtools />` panel.
- `sveltekit-webmcp/testing`: `mockModelContext`, `callTool`, `waitForTool` and a Playwright
  fixture.
