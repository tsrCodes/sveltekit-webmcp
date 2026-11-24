import { serverTool, type ServerPrompt, type ServerResource } from '#lib/server/index.js';
import { searchTodos } from './demo.remote.js';
import { searchTodosSchema } from './schemas.js';
import * as store from './store.server.js';

export const serverTools = [
	serverTool({
		name: 'list_todos',
		description: 'List the demo todos',
		readOnly: true,
		server: true,
		execute: () => store.listTodos()
	}),
	serverTool({
		name: 'search_todos',
		description: 'Search the demo todos by text',
		input: searchTodosSchema,
		readOnly: true,
		server: true,
		limit: { calls: 60, per: '1m' },
		// A real remote query, called on the server inside the request.
		execute: (input) => searchTodos(input)
	}),
	serverTool({
		name: 'reset_everything',
		description: 'Not served: server is false',
		server: false,
		execute: () => 'never runs'
	})
];

export const serverResources: ServerResource[] = [
	{
		uri: 'demo://todos',
		name: 'todos',
		title: 'Demo todos',
		description: 'Every demo todo as JSON',
		mimeType: 'application/json',
		read: () => JSON.stringify(store.listTodos())
	}
];

export const serverPrompts: ServerPrompt[] = [
	{
		name: 'plan_my_day',
		title: 'Plan my day',
		description: 'Turn the demo todos into a plan',
		arguments: [{ name: 'hours', description: 'Hours available' }],
		get: ({ hours = '8' }) =>
			`Read demo://todos and plan the next ${hours} hours. Put the quickest wins first.`
	}
];
