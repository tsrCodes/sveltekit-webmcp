import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { flushSync } from 'svelte';
import { getModelContext } from '#lib/core/model-context.js';
import { fromSpecAnnotations } from '#lib/core/annotations.js';
import { isSupported, registeredTools, type Tool, type ToolSchema } from '#lib/index.js';
import { callTool, mockModelContext, waitForTool } from '#lib/testing/index.js';
import ToolHost from './fixtures/ToolHost.svelte';
import { installFakeToolManager, type OptionsPlacement } from './fixtures/fake-tool-manager.js';

const PLACEMENTS: OptionsPlacement[] = ['tool', 'options'];

describe.each(PLACEMENTS)('window.toolManager, options read from the %s argument', (placement) => {
	let fake: ReturnType<typeof installFakeToolManager>;

	beforeEach(() => {
		fake = installFakeToolManager(placement);
	});

	afterEach(() => fake.restore());

	const listed = async (name: string) => {
		await waitForTool(name);
		return (await getModelContext()!.getTools()).find((tool) => tool.name === name)!;
	};

	it('counts as supported and reuses one tool source', async () => {
		expect(isSupported.current).toBe(true);
		expect(getModelContext()).toBe(getModelContext());
		expect(fake.sourceCount()).toBe(1);
	});

	it('registers without schemas, runs, and unregisters on unmount', async () => {
		const view = render(ToolHost, {
			options: { name: 'echo', description: 'Echo', execute: (input: unknown) => input }
		});
		const tool = await listed('echo');
		expect(tool.inputSchema).toEqual({ type: 'object' });
		expect(tool.outputSchema).toEqual({});
		const result = await callTool('echo', { hello: 'world' });
		expect(result.isError).toBe(false);
		expect(JSON.parse(result.content[0].text)).toEqual({ hello: 'world' });
		await view.unmount();
		expect(fake.names()).toEqual([]);
	});

	it('maps hints to the enum annotations and back', async () => {
		render(ToolHost, {
			options: {
				name: 'feed',
				description: 'Read the feed',
				readOnly: true,
				untrusted: true,
				debugging: true,
				execute: () => 'ok'
			}
		});
		const { annotations } = await listed('feed');
		expect(annotations).toEqual({
			effectHint: 'none',
			outputTrustHint: 'untrusted',
			audienceHint: 'developer'
		});
		expect(fromSpecAnnotations(annotations)).toEqual({
			readOnly: true,
			untrusted: true,
			debugging: true
		});
	});

	it('lets consequential win over readOnly', async () => {
		render(ToolHost, {
			options: {
				name: 'pay',
				description: 'Pay',
				readOnly: true,
				consequential: true,
				execute: () => 'ok'
			}
		});
		expect((await listed('pay')).annotations).toEqual({ effectHint: 'consequential' });
	});

	it('passes the exposed origins on', async () => {
		render(ToolHost, {
			options: {
				name: 'shared',
				description: 'Shared',
				exposedTo: ['https://example.com'],
				execute: () => 'ok'
			}
		});
		await waitForTool('shared');
		expect(fake.exposed.get('shared')).toEqual(['https://example.com']);
	});

	it('re-registers when the description changes', async () => {
		const state = $state({ description: 'Before' });
		let instance: Tool<ToolSchema | undefined> | undefined;
		render(ToolHost, {
			options: () => ({ name: 'live', description: state.description, execute: () => 'ok' }),
			onTool: (t) => (instance = t)
		});
		await waitForTool('live');
		state.description = 'After';
		flushSync();
		await expect.poll(async () => (await listed('live')).description).toBe('After');
		expect(instance?.error).toBeUndefined();
	});

	it('keeps registeredTools live', async () => {
		const seen: string[][] = [];
		const stop = $effect.root(() => {
			$effect(() => {
				seen.push(registeredTools.current.map((tool) => tool.name));
			});
		});
		render(ToolHost, { options: { name: 'late', description: 'Late', execute: () => 'ok' } });
		await expect.poll(() => seen.at(-1)).toEqual(['late']);
		stop();
	});

	it('keeps text that looks like JSON as text', async () => {
		render(ToolHost, { options: { name: 'text', description: 'Text', execute: () => '42' } });
		expect((await callTool('text')).content[0].text).toBe('42');
	});

	it('is ignored when tools cannot be executed yet', () => {
		Object.defineProperty(window, 'Tool', { value: class {}, configurable: true });
		expect(getModelContext()).toBeUndefined();
	});

	it('is hidden while the mock is installed', () => {
		const mock = mockModelContext();
		expect(getModelContext()).toBe(mock);
		mock.restore();
		expect(getModelContext()).not.toBe(mock);
		expect(isSupported.current).toBe(true);
	});
});
