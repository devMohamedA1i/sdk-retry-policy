export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  jitter?: 'full' | 'equal' | 'none';
  retryableStatuses?: number[];
  shouldRetry?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetAfterMs?: number;
  now?: () => number;
}

export class CircuitOpenError extends Error {
  constructor() {
    super('circuit breaker is open');
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  failures = 0;
  openedAt: number | null = null;

  constructor(private options: CircuitBreakerOptions = {}) {}

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  isOpen(): boolean {
    if (this.openedAt === null) return false;
    const reset = this.options.resetAfterMs ?? 30000;
    if (this.now() - this.openedAt >= reset) {
      this.openedAt = null;
      this.failures = 0;
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure(): void {
    this.failures += 1;
    const threshold = this.options.failureThreshold ?? 5;
    if (this.failures >= threshold) {
      this.openedAt = this.now();
    }
  }
}

export function parseRetryAfter(header: string | null, nowMs = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const when = Date.parse(trimmed);
  return Number.isNaN(when) ? null : Math.max(0, when - nowMs);
}

export function computeDelay(attempt: number, options: RetryOptions = {}): number {
  const base = options.baseDelayMs ?? 100;
  const factor = options.backoffFactor ?? 2;
  const max = options.maxDelayMs ?? 10000;
  const raw = Math.min(max, base * Math.pow(factor, attempt));
  const jitter = options.jitter ?? 'full';
  const random = options.random ?? Math.random;
  if (jitter === 'none') return raw;
  if (jitter === 'equal') return raw / 2 + random() * (raw / 2);
  return random() * raw;
}

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
  breaker?: CircuitBreaker,
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const retryable = options.retryableStatuses ?? [408, 429, 500, 502, 503, 504];
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (breaker && breaker.isOpen()) throw new CircuitOpenError();
    try {
      const value = await fn(attempt);
      breaker?.recordSuccess();
      return value;
    } catch (e) {
      lastError = e;
      breaker?.recordFailure();
      const status = (e as { status?: number })?.status;
      const statusRetryable = status === undefined ? true : retryable.includes(status);
      const policyRetryable = options.shouldRetry ? options.shouldRetry(e) : true;
      if (attempt >= maxAttempts - 1 || !statusRetryable || !policyRetryable) {
        throw e;
      }
      const retryAfterHeader = (e as { retryAfter?: string | null })?.retryAfter;
      const retryAfterMs = parseRetryAfter(retryAfterHeader ?? null);
      await sleep(retryAfterMs ?? computeDelay(attempt, options));
    }
  }
  throw lastError;
}
