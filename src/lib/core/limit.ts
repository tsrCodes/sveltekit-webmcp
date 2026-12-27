/** Window length: a number of milliseconds, or a string like `'30s'`, `'1m'`, `'2h'`. */
export type LimitWindow = number | `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`;

export interface RateLimit {
	/** Calls allowed inside one window. */
	calls: number;
	/** Window length. */
	per: LimitWindow;
}

export interface Limiter {
	/** Record a call. Returns `false` when the call is over the limit. */
	take(now?: number): boolean;
	/** Milliseconds until the next call is allowed (0 when one is allowed now). */
	retryAfter(now?: number): number;
	/** `true` when no call counts against the limit any more. */
	isIdle(now?: number): boolean;
	reset(): void;
}

const UNIT_MS: Record<string, number> = {
	ms: 1,
	s: 1_000,
	m: 60_000,
	h: 3_600_000,
	d: 86_400_000
};

const WINDOW_PATTERN = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/;

export function parseWindow(window: LimitWindow): number {
	if (typeof window === 'number') {
		if (window > 0) return window;
		throw new RangeError(`Rate limit window must be positive, got ${window}`);
	}
	const match = WINDOW_PATTERN.exec(window.trim());
	if (!match) throw new RangeError(`Invalid rate limit window "${window}"`);
	return Number(match[1]) * UNIT_MS[match[2]];
}

/** Check a limit and turn its window into milliseconds. Throws `RangeError` when invalid. */
export function resolveLimit(limit: RateLimit): { calls: number; windowMs: number } {
	if (!Number.isInteger(limit.calls) || limit.calls < 1) {
		throw new RangeError(`Rate limit calls must be a positive integer, got ${limit.calls}`);
	}
	return { calls: limit.calls, windowMs: parseWindow(limit.per) };
}

/** Sliding-window limiter for one key, kept in memory. */
export function createLimiter(limit: RateLimit): Limiter {
	const { windowMs } = resolveLimit(limit);
	let stamps: number[] = [];

	const prune = (now: number) => {
		stamps = stamps.filter((stamp) => now - stamp < windowMs);
	};

	return {
		take(now = Date.now()) {
			prune(now);
			if (stamps.length >= limit.calls) return false;
			stamps = [...stamps, now];
			return true;
		},
		retryAfter(now = Date.now()) {
			prune(now);
			if (stamps.length < limit.calls) return 0;
			return windowMs - (now - stamps[0]);
		},
		isIdle(now = Date.now()) {
			prune(now);
			return stamps.length === 0;
		},
		reset() {
			stamps = [];
		}
	};
}

/**
 * Where server rate-limit counts live. Swap the in-memory default for a
 * shared store (Redis, a KV) so limits hold across serverless instances.
 */
export interface RateLimitStore {
	/**
	 * Count one call for `key`. Resolve `0` when the call is allowed, or the
	 * milliseconds until the next call is allowed when it is not.
	 */
	hit(key: string, limit: { calls: number; windowMs: number }): number | Promise<number>;
}

// Past this many keys, idle ones are dropped so per-user keys cannot grow forever.
const SWEEP_AT = 10_000;

/**
 * The default store: per-process memory. Fine for one long-lived server.
 * Keys with calls still inside their window are never dropped, since that
 * would hand those calls back, so memory follows the number of active keys.
 */
export function memoryLimitStore(): RateLimitStore {
	const limiters = new Map<string, Limiter>();
	let sweepAt = SWEEP_AT;
	const sweep = (now: number) => {
		for (const [key, limiter] of limiters) {
			if (limiter.isIdle(now)) limiters.delete(key);
		}
		// Wait until the map doubles, so busy stores do not scan on every new key.
		sweepAt = Math.max(SWEEP_AT, limiters.size * 2);
	};
	return {
		hit(key, { calls, windowMs }) {
			const now = Date.now();
			// Handles sharing a store may limit the same key differently.
			const id = `${calls}/${windowMs}:${key}`;
			let limiter = limiters.get(id);
			if (!limiter) {
				if (limiters.size >= sweepAt) sweep(now);
				limiter = createLimiter({ calls, per: windowMs });
				limiters.set(id, limiter);
			}
			return limiter.take(now) ? 0 : limiter.retryAfter(now);
		}
	};
}
