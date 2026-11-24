// Throws if this module is ever imported in the browser.
import '$app/server';
export {
	webmcpHandle,
	toolsPolicy,
	type WebMCPHandleOptions,
	type ToolsAllow
} from '#lib/server/handle.js';
export {
	mcpHandle,
	serverTool,
	SUPPORTED_PROTOCOL_VERSIONS,
	type McpHandleOptions,
	type ServerTool,
	type AnyServerTool
} from '#lib/server/mcp.js';
export {
	RESOURCE_NOT_FOUND,
	type ServerResource,
	type ResourceBody
} from '#lib/server/resources.js';
export { type ServerPrompt, type PromptArgument, type PromptMessage } from '#lib/server/prompts.js';
export { memoryLimitStore, type RateLimitStore } from '#lib/core/limit.js';
