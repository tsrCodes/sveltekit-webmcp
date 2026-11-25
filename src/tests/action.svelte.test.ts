import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import * as z from 'zod';
import { actionTool, toFormData, type ActionToolOptions } from '#lib/kit/action.svelte.js';
import { setWebMCP } from '#lib/index.js';
import {
	callTool,
	mockModelContext,
	waitForTool,
	type MockModelContext
} from '#lib/testing/index.js';
import Setup from './fixtures/Setup.svelte';

// Kit's real deserialize and applyAction need the client router, which tests
// do not boot. Tests send plain JSON and watch the page updates instead.
const kit = vi.hoisted(() => ({
	applyAction: vi.fn(async () => {}),
	refreshAll: vi.fn(async () => {})
}));
vi.mock('$app/forms', () => ({
	deserialize: (text: string) => JSON.parse(text),
	applyAction: kit.applyAction
}));
vi.mock('$app/navigation', () => ({ refreshAll: kit.refreshAll }));

let ctx: MockModelContext;

beforeEach(() => {
	ctx = mockModelContext();
});

afterEach(() => ctx.restore());

const annotationsOf = async (name: string) =>
	(await ctx.getTools()).find((tool) => tool.name === name)?.annotations;

describe('actionTool()', () => {
	const respond = (body: unknown, status = 200) =>
		new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => vi.unstubAllGlobals());

	function setupSubscribe(update: ActionToolOptions<z.ZodType>['update'] = false) {
		render(Setup, {
			setup: () => {
				setWebMCP({ confirm: () => true });
				actionTool({
					name: 'subscribe',
					description: 'Subscribe to the newsletter',
					action: '?/subscribe',
					input: z.object({ email: z.string(), weekly: z.boolean().optional() }),
					update
				});
			}
		});
		return waitForTool('subscribe');
	}

	it('posts the input as form data to the action, like use:enhance', async () => {
		fetchMock.mockResolvedValue(
			respond({ type: 'success', status: 200, data: { subscribed: true } })
		);
		const update = vi.fn();
		await setupSubscribe(update);
		expect(await annotationsOf('subscribe')).toEqual({ consequentialHint: true });

		const result = await callTool('subscribe', { email: 'a@b.co', weekly: true });

		expect(result.isError).toBeFalsy();
		expect(result.content[0].text).toBe('{"subscribed":true}');
		const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
		expect(url.search).toBe('?/subscribe');
		expect(init.method).toBe('POST');
		expect(new Headers(init.headers).get('x-sveltekit-action')).toBe('true');
		const body = init.body as FormData;
		expect([...body.entries()]).toEqual([
			['email', 'a@b.co'],
			['weekly', 'true']
		]);
		expect(update).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
	});

	it('reports "Submitted" when the action returns nothing', async () => {
		fetchMock.mockResolvedValue(respond({ type: 'success', status: 204 }));
		await setupSubscribe();
		expect((await callTool('subscribe', { email: 'a@b.co' })).content[0].text).toBe('Submitted');
	});

	it('returns fail() data as an error the agent can fix', async () => {
		fetchMock.mockResolvedValue(
			respond({ type: 'failure', status: 400, data: { email: 'Already subscribed' } }, 400)
		);
		await setupSubscribe();
		const result = await callTool('subscribe', { email: 'a@b.co' });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toBe(
			'The action failed (400). Fix the input and try again:\n{"email":"Already subscribed"}'
		);
	});

	it('reports redirects and thrown errors', async () => {
		await setupSubscribe();
		fetchMock.mockResolvedValueOnce(
			respond({ type: 'redirect', status: 303, location: '/thanks' })
		);
		expect((await callTool('subscribe', { email: 'a@b.co' })).content[0].text).toBe(
			'Submitted, then redirected to /thanks'
		);
		fetchMock.mockResolvedValueOnce(
			respond({ type: 'error', status: 500, error: { message: 'Database down' } }, 500)
		);
		const failed = await callTool('subscribe', { email: 'a@b.co' });
		expect(failed.isError).toBe(true);
		expect(failed.content[0].text).toBe('The action threw an error (500): Database down');
	});

	it('turns a non-action response into an HTTP error', async () => {
		await setupSubscribe();
		fetchMock.mockResolvedValueOnce(respond('<h1>Bad gateway</h1>', 502));
		const result = await callTool('subscribe', { email: 'a@b.co' });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toBe('The action could not be reached (HTTP 502)');
	});

	it('updates the page like use:enhance by default', async () => {
		kit.applyAction.mockClear();
		kit.refreshAll.mockClear();
		await setupSubscribe(true);
		fetchMock.mockResolvedValueOnce(respond({ type: 'success', status: 200 }));
		await callTool('subscribe', { email: 'a@b.co' });
		expect(kit.refreshAll).toHaveBeenCalledTimes(1);
		expect(kit.applyAction).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'success' }));

		fetchMock.mockResolvedValueOnce(respond({ type: 'failure', status: 400, data: {} }, 400));
		await callTool('subscribe', { email: 'a@b.co' });
		expect(kit.refreshAll).toHaveBeenCalledTimes(1);
		expect(kit.applyAction).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'failure' }));

		fetchMock.mockResolvedValueOnce(respond({ type: 'redirect', status: 303, location: '/x' }));
		await callTool('subscribe', { email: 'a@b.co' });
		expect(kit.applyAction).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'redirect' }));

		fetchMock.mockResolvedValueOnce(respond({ type: 'error', error: 'boom' }, 500));
		const failed = await callTool('subscribe', { email: 'a@b.co' });
		expect(failed.content[0].text).toBe('The action threw an error: boom');
		expect(kit.applyAction).toHaveBeenCalledTimes(3);
	});

	it('uses a custom toFormData', async () => {
		fetchMock.mockResolvedValue(respond({ type: 'success', status: 200 }));
		render(Setup, {
			setup: () => {
				setWebMCP({ confirm: () => true });
				actionTool({
					name: 'done',
					description: 'Mark done',
					action: '/todos?/done',
					input: z.object({ done: z.boolean() }),
					toFormData: ({ done }) => {
						const data = new FormData();
						if (done) data.set('done', 'on');
						return data;
					},
					update: false
				});
			}
		});
		await waitForTool('done');
		await callTool('done', { done: true });
		const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
		expect(url.pathname).toBe('/todos');
		expect([...(init.body as FormData).entries()]).toEqual([['done', 'on']]);
	});
});

describe('toFormData()', () => {
	it('flattens agent input the way HTML forms send it', () => {
		const file = new Blob(['hi'], { type: 'text/plain' });
		const data = toFormData({
			title: 'Hi',
			count: 3,
			draft: false,
			tags: ['a', 'b'],
			meta: { x: 1 },
			attachment: file,
			skipped: null,
			missing: undefined
		});
		expect([...data.keys()]).toEqual([
			'title',
			'count',
			'draft',
			'tags',
			'tags',
			'meta',
			'attachment'
		]);
		expect(data.getAll('tags')).toEqual(['a', 'b']);
		expect(data.get('count')).toBe('3');
		expect(data.get('draft')).toBe('false');
		expect(data.get('meta')).toBe('{"x":1}');
		expect(data.get('attachment')).toBeInstanceOf(Blob);
		expect([...toFormData(undefined).keys()]).toEqual([]);
	});
});
