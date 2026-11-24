import { afterEach, describe, expect, it } from 'vitest';
import { callTool, mockModelContext, waitForTool, withErrorFlag } from '#lib/testing/index.js';
import type { SpecTool } from '#lib/core/model-context.js';

let restores: (() => void)[] = [];

function install() {
	const ctx = mockModelContext();
	restores = [...restores, () => ctx.restore()];
	return ctx;
}

afterEach(() => {
	// Undo in reverse so nested mocks put each other back.
	for (const restore of [...restores].reverse()) restore();
	restores = [];
});

function specTool(name: string, execute: SpecTool['execute']): SpecTool {
	return { name, description: name, inputSchema: { type: 'object' }, execute } as SpecTool;
}

describe('callTool / waitForTool', () => {
	it('explains what to do when no model context is installed', async () => {
		await expect(callTool('anything')).rejects.toThrow(/mockModelContext\(\)/);
	});

	it('times out with the tool name when nothing registers it', async () => {
		install();
		await expect(waitForTool('missing', 30)).rejects.toThrow('Tool "missing" was not registered');
	});

	it('turns an undefined result into null text and flags errors explicitly', async () => {
		const ctx = install();
		await ctx.registerTool(specTool('nothing', () => undefined));
		expect(await callTool('nothing')).toEqual({
			content: [{ type: 'text', text: 'null' }],
			isError: false
		});
		expect(withErrorFlag({ content: [], isError: true }).isError).toBe(true);
	});
});

describe('mockModelContext', () => {
	it('rejects duplicates, honours aborted signals and fails on demand', async () => {
		const ctx = install();
		const tool = specTool('dup', () => 'x');
		await ctx.registerTool(tool);
		await expect(ctx.registerTool(tool)).rejects.toThrow(/already registered/);

		const aborted = AbortSignal.abort();
		await ctx.registerTool(
			specTool('never', () => 'x'),
			{ signal: aborted }
		);
		expect(ctx.names).toEqual(['dup']);

		ctx.failNextRegistration(new Error('policy'));
		await expect(ctx.registerTool(specTool('blocked', () => 'x'))).rejects.toThrow('policy');
		await ctx.registerTool(specTool('after', () => 'x'));
		expect(ctx.names).toEqual(['dup', 'after']);
	});

	it('unregisters on abort and refuses to run unknown tools', async () => {
		const ctx = install();
		const controller = new AbortController();
		await ctx.registerTool(
			specTool('temp', () => 'x'),
			{ signal: controller.signal }
		);
		const [listed] = await ctx.getTools();
		expect(listed).toMatchObject({ name: 'temp', title: '', origin: location.origin });
		controller.abort();
		expect(ctx.names).toEqual([]);
		await expect(ctx.executeTool(listed)).rejects.toThrow(/not registered/);
		ctx.cancel('temp');
	});

	it('aborts running calls on cancel and passes the caller signal through', async () => {
		const ctx = install();
		let seen: AbortSignal | undefined;
		await ctx.registerTool(
			specTool(
				'slow',
				(_input, { signal }) =>
					new Promise((resolve) => {
						seen = signal;
						signal.addEventListener('abort', () => resolve('stopped'));
					})
			)
		);
		const [listed] = await ctx.getTools();
		const running = ctx.executeTool(listed, {}, { signal: new AbortController().signal });
		await expect.poll(() => seen !== undefined).toBe(true);
		ctx.cancel('slow');
		expect(await running).toBe('"stopped"');
	});

	it('restores an earlier mock when nested', async () => {
		const outer = install();
		await outer.registerTool(specTool('outer', () => 'x'));
		const inner = mockModelContext();
		expect(inner.names).toEqual([]);
		inner.restore();
		expect((await callTool('outer')).isError).toBe(false);
	});
});
