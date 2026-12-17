# sdk-retry-policy

Composable retry policy with full/equal jitter backoff, `Retry-After` parsing, status filtering, and a circuit breaker. A TypeScript package for TypeScript SDK primitives, auth, telemetry, and developer tooling that runs locally, with a test suite designed to pass completely offline.

## Problem

Transient failures need disciplined retries — not immediate loops or thundering herds. This policy backs off with jitter, honors server delays, and trips a breaker under sustained failure.

## Quickstart

1. Install:

```bash
npm install
```

2. Use it:

```ts
import { withRetry } from './src/index';
const data = await withRetry(() => callApi());
```

3. Run checks:

```bash
npm run lint && npm test && npm run build
```

## Architecture

Attempts sleep `base * factor^attempt` capped at `maxDelayMs`, jittered or `Retry-After`-driven. Only retryable statuses (408/429/5xx by default) retry; the breaker fails fast once open.

## Usage

```ts
import { withRetry, CircuitBreaker } from './src/index';
const breaker = new CircuitBreaker({ failureThreshold: 5 });
await withRetry(fetchOnce, { maxAttempts: 4 }, breaker);
```

## License

Apache-2.0. See [LICENSE](LICENSE).
