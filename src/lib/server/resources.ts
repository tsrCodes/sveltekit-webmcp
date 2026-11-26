// Throws if this module is ever imported in the browser.
import '$app/server';
import type { RequestEvent } from '@sveltejs/kit';
import { RpcFailure, RPC_ERRORS, type RpcRequest } from '#lib/server/jsonrpc.js';

/** What a resource read can return: plain text, or bytes for binary content. */
export type ResourceBody = string | { text: string } | { blob: Uint8Array };

/** Read-only data an MCP client can list and fetch, like a file or a page. */
export interface ServerResource {
	/** Unique id, e.g. `'docs://getting-started'`. */
	uri: string;
	name: string;
	title?: string;
	description?: string;
	/** Default `text/plain` for text, `application/octet-stream` for bytes. */
	mimeType?: string;
	/** Runs on the server with the request event, so `locals` carries your auth. */
	read: (event: RequestEvent) => ResourceBody | Promise<ResourceBody>;
}

/** MCP's error code for a URI the server does not know. */
export const RESOURCE_NOT_FOUND = -32002;

// Big enough to be fast, small enough to stay under argument-count limits.
// A multiple of 3 bytes, so each chunk encodes to base64 with no padding and
// the pieces join into the same string as encoding the whole thing at once.
const BASE64_CHUNK = 3 * 0x2000;

type NativeBase64 = Uint8Array & { toBase64?: () => string };

/**
 * Prefer the native `Uint8Array#toBase64` (no copy). Otherwise fall back to
 * `btoa`, which exists in Node, Deno, Bun and Workers where `Buffer` may not.
 */
function toBase64(bytes: Uint8Array): string {
	const native = (bytes as NativeBase64).toBase64;
	if (typeof native === 'function') return native.call(bytes);
	// Encode chunk by chunk, so no binary string the size of the whole blob
	// is ever built next to the base64 result.
	const parts: string[] = [];
	for (let start = 0; start < bytes.length; start += BASE64_CHUNK) {
		parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + BASE64_CHUNK))));
	}
	return parts.join('');
}

function listEntry(resource: ServerResource) {
	return {
		uri: resource.uri,
		name: resource.name,
		...(resource.title !== undefined && { title: resource.title }),
		...(resource.description !== undefined && { description: resource.description }),
		...(resource.mimeType !== undefined && { mimeType: resource.mimeType })
	};
}

function contents(resource: ServerResource, body: ResourceBody) {
	if (typeof body === 'object' && 'blob' in body) {
		return {
			uri: resource.uri,
			mimeType: resource.mimeType ?? 'application/octet-stream',
			blob: toBase64(body.blob)
		};
	}
	const text = typeof body === 'string' ? body : body.text;
	return { uri: resource.uri, mimeType: resource.mimeType ?? 'text/plain', text };
}

/** Answers `resources/list` and `resources/read` for a fixed set of resources. */
export function resourceHandlers(resources: readonly ServerResource[]) {
	const byUri = new Map(resources.map((resource) => [resource.uri, resource]));
	if (byUri.size !== resources.length) throw new TypeError('Resource URIs must be unique');
	return {
		list: () => ({ resources: resources.map(listEntry) }),
		async read(params: RpcRequest['params'], event: RequestEvent) {
			const uri = params?.uri;
			if (typeof uri !== 'string') {
				throw new RpcFailure({ ...RPC_ERRORS.invalidParams, message: 'Missing uri' });
			}
			const resource = byUri.get(uri);
			if (!resource) {
				throw new RpcFailure({ code: RESOURCE_NOT_FOUND, message: 'Resource not found' });
			}
			return { contents: [contents(resource, await resource.read(event))] };
		}
	};
}
