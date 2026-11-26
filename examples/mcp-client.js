// A minimal non-browser agent: talks to an app's mcpHandle() endpoint over
// plain HTTP, the way an MCP client would. No SDK needed.
//
//   pnpm build && pnpm preview          # in one terminal
//   node examples/mcp-client.js http://localhost:4173/mcp
//
// Pass a bearer token as the second argument if your authorize() wants one.

const endpoint = process.argv[2] ?? 'http://localhost:4173/mcp';
const token = process.argv[3];
const TIMEOUT_MS = 15_000;
let nextId = 1;

async function rpc(method, params) {
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream',
			...(token && { authorization: `Bearer ${token}` })
		},
		body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
		// Fail clearly instead of hanging if the server stops answering
		signal: AbortSignal.timeout(TIMEOUT_MS)
	}).catch((error) => {
		if (error.name !== 'TimeoutError') throw error;
		throw new Error(`${method}: no answer within ${TIMEOUT_MS / 1000}s`);
	});
	if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
	const body = await response.json();
	if (body.error) throw new Error(`${method}: ${body.error.message} (${body.error.code})`);
	return body.result;
}

function show(title, value) {
	console.log(
		`\n# ${title}\n${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`
	);
}

async function main() {
	const init = await rpc('initialize', {
		protocolVersion: '2025-11-25',
		capabilities: {},
		clientInfo: { name: 'example-agent', version: '1.0.0' }
	});
	show('Server', `${init.serverInfo.name} speaking MCP ${init.protocolVersion}`);

	const { tools } = await rpc('tools/list');
	show('Tools', tools.map((tool) => `${tool.name}: ${tool.description}`).join('\n'));

	const search = tools.find((tool) => tool.name === 'search_todos');
	if (search) {
		const result = await rpc('tools/call', {
			name: 'search_todos',
			arguments: { query: 'draft' }
		});
		show('search_todos { query: "draft" }', result.content.map((part) => part.text).join('\n'));
	}

	if (init.capabilities.resources) {
		const { resources } = await rpc('resources/list');
		for (const resource of resources) {
			const { contents } = await rpc('resources/read', { uri: resource.uri });
			show(`Resource ${resource.uri}`, contents[0].text ?? `<${contents[0].mimeType} bytes>`);
		}
	}

	if (init.capabilities.prompts) {
		const { prompts } = await rpc('prompts/list');
		for (const prompt of prompts) {
			// A real agent fills these in; this example only reads prompts that
			// work with their defaults.
			const required = (prompt.arguments ?? []).filter((argument) => argument.required);
			if (required.length > 0) {
				const names = required.map((argument) => argument.name).join(', ');
				show(`Prompt ${prompt.name}`, `(skipped: needs ${names})`);
				continue;
			}
			const { messages } = await rpc('prompts/get', { name: prompt.name, arguments: {} });
			show(`Prompt ${prompt.name}`, messages.map((message) => message.content.text).join('\n'));
		}
	}
}

main().catch((error) => {
	console.error(error.message);
	process.exit(1);
});
