import { describe, expect, it, vi } from 'vitest';
import { CircuitBreaker, computeDelay, parseRetryAfter, withRetry } from '../src/index';

describe('withRetry', () => {
  it('retries until success', async () => {
    let calls = 0;
    const value = await withRetry(async () => {
      calls += 1;
      if (calls < 3) throw new Error('flaky');
      return 'done';
    }, { sleep: async () => {}, jitter: 'none' });
    expect(value).toBe('done');
    expect(calls).toBe(3);
  });

  it('does not retry non-retryable statuses', async () => {
    let calls = 0;
    await expect(withRetry(async () => {
      calls += 1;
      throw Object.assign(new Error('bad'), { status: 400 });
    }, { sleep: async () => {} })).rejects.toThrow('bad');
    expect(calls).toBe(1);
  });

  it('respects Retry-After delays', async () => {
    const delays: number[] = [];
    let calls = 0;
    await withRetry(async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('slow'), { status: 429, retryAfter: '2' });
      }
      return 1;
    }, { sleep: async (ms) => { delays.push(ms); } });
    expect(delays).toEqual([2000]);
  });
});

describe('helpers', () => {
  it('computeDelay grows exponentially with cap', () => {
    expect(computeDelay(0, { jitter: 'none' })).toBe(100);
    expect(computeDelay(2, { jitter: 'none' })).toBe(400);
    expect(computeDelay(100, { jitter: 'none', maxDelayMs: 500 })).toBe(500);
  });

  it('parseRetryAfter handles seconds and dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('not a date')).toBeNull();
  });

  it('circuit breaker opens after threshold', async () => {
    const breaker = new CircuitBreaker({ failureThreshold: 2, resetAfterMs: 1000, now: () => 0 });
    const fn = vi.fn(async () => { throw new Error('down'); });
    await expect(withRetry(fn, { maxAttempts: 1, sleep: async () => {} }, breaker)).rejects.toThrow();
    await expect(withRetry(fn, { maxAttempts: 1, sleep: async () => {} }, breaker)).rejects.toThrow();
    expect(breaker.isOpen()).toBe(true);
    await expect(withRetry(fn, { sleep: async () => {} }, breaker)).rejects.toThrow('circuit');
  });
});
