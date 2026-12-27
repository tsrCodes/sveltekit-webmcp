import { expect, test } from 'sveltekit-webmcp/testing/playwright';

test('home page has WebMCP running and the footer credit', async ({ page, webmcp }) => {
	await page.goto('/');
	await webmcp.waitForTool('navigate');
	await expect(page.getByText(/WebMCP is running on this page/)).toBeVisible();
	const credit = page.getByRole('link', { name: 'Oggy' });
	await expect(credit).toHaveAttribute('href', 'https://github.com/tsrCodes');
});

test('an agent adds a todo, and bad input comes back as an error', async ({ page, webmcp }) => {
	await page.goto('/docs/tools');
	await webmcp.waitForTool('docs_add_todo');
	const ok = await webmcp.callTool('docs_add_todo', { text: 'Buy milk' });
	expect(ok.content[0].text).toBe('Added "Buy milk"');
	await expect(page.getByRole('listitem').filter({ hasText: 'Buy milk' })).toBeVisible();
	const bad = await webmcp.callTool('docs_add_todo', { text: '' });
	expect(bad.isError).toBe(true);
});

test('consequential tools wait for the confirm dialog', async ({ page, webmcp }) => {
	await page.goto('/docs/config');
	await webmcp.waitForTool('docs_transfer_points');
	const [declined] = await Promise.all([
		webmcp.callTool('docs_transfer_points', { amount: 5 }),
		page.getByRole('button', { name: 'Decline' }).click()
	]);
	expect(declined.content[0].text).toBe('User declined');
	const [allowed] = await Promise.all([
		webmcp.callTool('docs_transfer_points', { amount: 5 }),
		page.getByRole('button', { name: 'Allow' }).click()
	]);
	expect(allowed.content[0].text).toContain('Balance: 95');
});

test('attachTool registers per element', async ({ page, webmcp }) => {
	await page.goto('/docs/attach');
	await webmcp.waitForTool('docs_open_marker_2');
	const result = await webmcp.callTool('docs_open_marker_2');
	expect(result.content[0].text).toBe('Opened Kyoto');
	await page.getByRole('button', { name: 'Remove' }).nth(1).click();
	await expect.poll(() => webmcp.listTools()).not.toContain('docs_open_marker_2');
});

test('remote form and command tools run the real remote functions', async ({
	page,
	webmcp
}, testInfo) => {
	// The todo list lives on the shared preview server, so each project adds
	// its own item and a second project run does not see a duplicate.
	const todoText = `From the e2e agent (${testInfo.project.name})`;
	await page.goto('/docs/kit');
	await webmcp.waitForTool('docs_create_post');
	const [post] = await Promise.all([
		webmcp.callTool('docs_create_post', {
			title: 'Agent post',
			content: 'Written by an agent through formTool.'
		}),
		page.getByRole('button', { name: 'Allow' }).click()
	]);
	expect(post.content[0].text).toContain('"title":"Agent post"');
	await expect(page.getByLabel('Title')).toHaveValue('Agent post');

	const [todo] = await Promise.all([
		webmcp.callTool('docs_remote_add_todo', { text: todoText }),
		page.getByRole('button', { name: 'Allow' }).click()
	]);
	expect(todo.isError).toBe(false);
	await expect(page.getByText(todoText, { exact: true })).toBeVisible();
});

test('navigation is allow-listed and page context is opt-in', async ({ page, webmcp }) => {
	await page.goto('/docs/navigation');
	await webmcp.waitForTool('get_page_context');
	const context = await webmcp.callTool('get_page_context');
	expect(context.content[0].text).toContain('Desk lamp');
	expect(context.content[0].text).not.toContain('Supplier margin');
	expect((await webmcp.callTool('navigate', { route: '/admin' })).isError).toBe(true);
	await webmcp.callTool('navigate', { route: '/docs/server' });
	await expect(page).toHaveURL(/\/docs\/server$/);
});

test('server sets headers and serves MCP', async ({ request }) => {
	const html = await request.get('/');
	expect(html.headers()['permissions-policy']).toBe('tools=(self)');
	const list = await request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }
	});
	const body = await list.json();
	expect(body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
		'list_todos',
		'search_todos'
	]);
	// search_todos calls a real remote query on the server.
	const call = await request.post('/mcp', {
		data: {
			jsonrpc: '2.0',
			id: 2,
			method: 'tools/call',
			params: { name: 'search_todos', arguments: { query: 'draft' } }
		}
	});
	// Raw MCP wire format: a success simply has no isError field.
	const result = (await call.json()).result;
	expect(result.isError).toBeUndefined();
	expect(result.content[0].text).toContain('Read the WebMCP draft');
});

test('server serves resources and prompts over MCP', async ({ request }) => {
	const rpc = async (id: number, method: string, params?: object) =>
		(await request.post('/mcp', { data: { jsonrpc: '2.0', id, method, params } })).json();
	const init = await rpc(1, 'initialize', { protocolVersion: '2025-11-25' });
	expect(Object.keys(init.result.capabilities).sort()).toEqual(['prompts', 'resources', 'tools']);
	const read = await rpc(2, 'resources/read', { uri: 'demo://todos' });
	const todos = JSON.parse(read.result.contents[0].text) as { text: string }[];
	expect(todos.some((todo) => todo.text === 'Read the WebMCP draft')).toBe(true);
	const prompt = await rpc(3, 'prompts/get', { name: 'plan_my_day', arguments: { hours: '2' } });
	expect(prompt.result.messages[0].content.text).toContain('next 2 hours');
});

test('devtools fires a tool by hand', async ({ page, webmcp }) => {
	await page.goto('/docs/devtools');
	await webmcp.waitForTool('docs_echo');
	await page.getByRole('button', { name: /^WebMCP/ }).click();
	await page.getByRole('button', { name: /docs_echo/ }).click();
	await page.getByLabel('Input (JSON)').fill('{"message":"hi"}');
	await page.getByRole('button', { name: 'Run docs_echo' }).click();
	await expect(page.getByText('You said: hi').first()).toBeVisible();
});

test('the native run really uses the browser API', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name !== 'chrome-native', 'Only meaningful with the native flag');
	await page.goto('/');
	const isNative = await page.evaluate(() => {
		const getters = [
			Object.getOwnPropertyDescriptor(Document.prototype, 'modelContext')?.get,
			Object.getOwnPropertyDescriptor(window, 'toolManager')?.get
		];
		return getters.some(
			(getter) =>
				getter !== undefined && Function.prototype.toString.call(getter).includes('[native code]')
		);
	});
	expect(isNative).toBe(true);
});

test('an agent posts to a classic form action', async ({ page, webmcp }) => {
	await page.goto('/docs/kit');
	await webmcp.waitForTool('docs_subscribe');
	const allow = () => page.getByRole('button', { name: 'Allow' }).click();

	const [bad] = await Promise.all([webmcp.callTool('docs_subscribe', { email: 'nope' }), allow()]);
	expect(bad.isError).toBe(true);
	expect(bad.content[0].text).toContain('Enter a valid email address');
	await expect(page.getByText('Enter a valid email address')).toBeVisible();

	const [ok] = await Promise.all([
		webmcp.callTool('docs_subscribe', { email: 'ada@example.com', weekly: true }),
		allow()
	]);
	expect(JSON.parse(ok.content[0].text)).toEqual({ subscribed: 'ada@example.com', weekly: true });
	await expect(page.getByText('Subscribed ada@example.com (weekly)')).toBeVisible();
});
