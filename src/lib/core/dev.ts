import { dev } from '$app/env';

/** True in Vite dev builds and in tests. */
export const isDev: boolean = dev;

/** Warn once per message, only in development. */
const seen = new Set<string>();

export function devWarn(message: string): void {
	if (!isDev || seen.has(message)) return;
	seen.add(message);
	console.warn(`[sveltekit-webmcp] ${message}`);
}

/**
 * Call an app-supplied hook (logging, metrics). A hook that throws is
 * reported but never changes the tool result the agent gets.
 */
export function runHook(name: string, hook: () => unknown): void {
	const report = (error: unknown) => console.error(`[sveltekit-webmcp] ${name} failed`, error);
	try {
		const returned = hook();
		if (returned instanceof Promise) returned.catch(report);
	} catch (error) {
		report(error);
	}
}
