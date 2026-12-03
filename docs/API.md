# @oxog/delay API Reference

Complete API documentation for the @oxog/delay library. Every signature below
matches the published type declarations.

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [General Behaviour](#general-behaviour)
- [Core API](#core-api)
- [Time Units](#time-units)
- [Human-Friendly Syntax](#human-friendly-syntax)
- [Cancellable Delays](#cancellable-delays)
- [Conditional Delays](#conditional-delays)
- [Retry Mechanism](#retry-mechanism)
- [Repeating Delays](#repeating-delays)
- [Randomization](#randomization)
- [High-Precision Timing](#high-precision-timing)
- [Promise Utilities](#promise-utilities)
- [Rate Limiting](#rate-limiting)
- [Browser Utilities](#browser-utilities)
- [Batch Processing](#batch-processing)
- [Plugin System](#plugin-system)
- [Error Handling](#error-handling)
- [TypeScript Types](#typescript-types)

## Installation

```bash
npm install @oxog/delay
```

Requires Node.js 18+ (or any modern browser). Ships ESM and CommonJS builds
with separate type declarations for each.

```typescript
import delay from '@oxog/delay';            // ESM
const { delay } = require('@oxog/delay');   // CommonJS (also available as `.default`)
```

## Quick Start

```typescript
import delay from '@oxog/delay';

await delay(1000);            // Wait 1 second
await delay.seconds(2);       // Wait 2 seconds
await delay.for('1m 30s');    // Wait 1 minute 30 seconds

const cancellable = delay.cancellable(5000);
setTimeout(() => cancellable.cancel(), 2000);
await cancellable.catch(() => console.log('cancelled'));
```

## General Behaviour

- **Invalid input rejects.** Every function that returns a promise reports
  invalid arguments (negative/NaN/Infinity durations, bad time strings, …) by
  returning a rejected promise with a `DelayError`; it never throws
  synchronously.
- **Long delays are supported.** `setTimeout` only accepts up to 2^31-1 ms
  (~24.8 days) and fires after ~1 ms for anything larger. All timers in this
  library chain shorter timeouts, so `delay.days(30)` really waits 30 days.
- **Cancellation is consistent.** Aborting a delay (via `AbortSignal` or
  `cancel()`) clears its timers and rejects with
  `DelayError { code: 'DELAY_CANCELLED', message: 'Delay was cancelled' }`; the
  signal's `reason`, if any, is in `error.details.reason`.
- **`unref`** (Node.js only): pass `{ unref: true }` so a pending timer does not
  keep the process alive.

## Core API

### `delay(ms: number, options?: DelayOptions): Promise<void>`

Creates a basic delay for the specified number of milliseconds.

```typescript
interface DelayOptions {
  signal?: AbortSignal;           // Cancellation signal
  onProgress?: ProgressCallback;  // Progress tracking
  progressInterval?: number;      // Progress update interval, > 0 (default: 100ms)
  unref?: boolean;                // Node.js: don't keep the process alive (default: false)
}
```

```typescript
// With progress tracking
await delay(5000, {
  onProgress: (elapsed, total) => {
    console.log(`Progress: ${Math.round((elapsed / total) * 100)}%`);
  },
  progressInterval: 100
});

// With cancellation
const controller = new AbortController();
setTimeout(() => controller.abort(), 2000);

try {
  await delay(5000, { signal: controller.signal });
} catch (error) {
  console.log('Delay was cancelled');
}
```

If `onProgress` throws, the delay rejects with that error and its timers are
cleared.

## Time Units

```typescript
delay.ms(milliseconds: number, options?: DelayOptions): Promise<void>
delay.seconds(seconds: number, options?: DelayOptions): Promise<void>
delay.minutes(minutes: number, options?: DelayOptions): Promise<void>
delay.hours(hours: number, options?: DelayOptions): Promise<void>
delay.days(days: number, options?: DelayOptions): Promise<void>
```

```typescript
await delay.seconds(2.5); // Wait 2.5 seconds
await delay.hours(0.5);   // Wait 30 minutes
```

## Human-Friendly Syntax

### `delay.for(timeString: string, options?: DelayOptions): Promise<void>`

A time string is one or more `<number><unit>` pairs, optionally separated by
spaces or commas. A bare number means milliseconds.

| Unit         | Accepted spellings                       |
| ------------ | ---------------------------------------- |
| milliseconds | `ms`, `millisecond`, `milliseconds`      |
| seconds      | `s`, `sec`, `second`, `seconds`          |
| minutes      | `m`, `min`, `minute`, `minutes`          |
| hours        | `h`, `hr`, `hour`, `hours`               |
| days         | `d`, `day`, `days`                       |

```typescript
await delay.for('2s');            // 2 seconds
await delay.for('1h 30m');        // 1 hour 30 minutes
await delay.for('1h30m');         // same
await delay.for('2 hours');       // 2 hours
await delay.for('1d, 2h, 30m');   // 1 day, 2 hours, 30 minutes
```

Anything else in the string (signs, stray words, `1.2.3s`) is rejected with
`INVALID_TIME_STRING` rather than silently ignored. `parseTimeString()` is
exported if you only need the number.

### `delay.until(target: Date | string | (() => boolean), options?: DelayOptions): Promise<void>`

```typescript
await delay.until(new Date('2030-12-31T23:59:59'));
await delay.until('14:30');     // Next 14:30 (today or tomorrow)
await delay.until('9:00 AM');   // Next 9:00 AM
await delay.until(() => ready); // Poll every 50ms until the predicate is true
```

A date in the past resolves immediately (with a console warning). An invalid
`Date` rejects with `INVALID_TIME`.

## Cancellable Delays

### `delay.cancellable<T = void>(ms: number, options?: DelayOptions): CancellableDelay<T>`

Returns a promise with `cancel()` and `isCancelled()`.

```typescript
const cancellable = delay.cancellable(5000);
setTimeout(() => cancellable.cancel(), 2000);

try {
  await cancellable;
  console.log('Completed');
} catch (error) {
  if (cancellable.isCancelled()) {
    console.log('Was cancelled');
  }
}
```

- `cancel()` after the delay has completed is a no-op (`isCancelled()` stays `false`).
- A cancelled delay that nobody awaits does not cause an unhandled rejection.
- An `options.signal` aborting also cancels it.

## Conditional Delays

### `delay.while(predicate: () => boolean, options?: DelayOptions): Promise<void>`

Wait while a condition is true (polled every 50ms).

```typescript
await delay.while(() => isLoading);
```

`delay.until(() => condition)` waits until a condition becomes true. Both accept
`signal` and `unref`. A predicate that throws rejects the promise. The predicate
must return a boolean synchronously: one that returns a promise (an `async`
function) rejects with `INVALID_OPTIONS`.

## Retry Mechanism

### `delay.retry<T>(fn: () => T | Promise<T>, options: RetryOptions): Promise<T>`

```typescript
interface RetryOptions {
  attempts: number;                                // Positive integer (or Infinity)
  delay: number | ((attempt: number) => number);   // Base delay in ms, or a function
  backoff?: 'linear' | 'exponential';              // Default 'linear'
  backoffFactor?: number;                          // Exponential factor, > 0 (default 2)
  maxDelay?: number;                               // Cap for computed delays, >= 0
  onRetry?: (error: Error, attempt: number) => void;
  retryIf?: (error: Error) => boolean;             // Return false to stop retrying
}
```

`fn` is called at most `attempts` times. Waits between attempts are
`delay * attempt` (linear) or `delay * backoffFactor^(attempt - 1)`
(exponential), capped at `maxDelay`. When all attempts fail the promise rejects
with `RETRY_EXHAUSTED` and the last error in `details.originalError`; an error
for which `retryIf` returns `false` is rethrown as-is.

```typescript
const result = await delay.retry(fetchData, {
  attempts: 5,
  delay: 1000,
  backoff: 'exponential',
  maxDelay: 30000,
  retryIf: (error) => error.message !== 'Not found',
});
```

## Repeating Delays

### `delay.repeat<T>(fn: () => T | Promise<T>, interval: number, options?: RepeatOptions): RepeatController`

Runs `fn` immediately, then again `interval` ms after each run completes.

```typescript
interface RepeatOptions {
  onError?: (error: Error) => void;  // Default: console.error
  stopOnError?: boolean;             // Default false
  unref?: boolean;                   // Node.js: don't keep the process alive
}

const controller = delay.repeat(() => poll(), 1000);
controller.pause();
controller.resume();
controller.stop();
```

## Randomization

### `delay.random(ms: number, options?: { jitter?: number }): Promise<void>`

Waits `ms ± ms * jitter` (jitter between 0 and 1, default 0.1).

### `delay.between(min: number, max: number): Promise<void>`

Waits a random duration in `[min, max)`.

`addJitter(ms, jitter)` and `randomBetween(min, max)` are exported for custom use.

## High-Precision Timing

### `delay.precise(ms: number): Promise<void>`

Sleeps in short `setTimeout` chunks and busy-waits the last few milliseconds
for sub-millisecond accuracy. Blocks the thread for up to ~4ms; use only when
you need the accuracy.

## Promise Utilities

### `delay.race<T>(promises: Promise<T>[], timeout: number, timeoutError?: Error): Promise<T>`

Settles with the first promise to settle, or rejects with `timeoutError` (default:
`DelayError` with code `TIMEOUT`) after `timeout` ms. The timer is cleared once
the race settles, and promises that reject later do not cause unhandled rejections.

```typescript
const result = await delay.race([fetch('/api/fast'), fetch('/api/slow')], 5000);
```

### `delay.timeout(ms: number, error?: Error, options?: TimeoutOptions): Promise<never>`

Returns a promise that rejects after `ms`. Typically used with `Promise.race`.
Pass a `signal` so the timer can be cleared once the work finishes (otherwise it
keeps a Node.js process alive until it fires), or `unref: true`.

```typescript
const controller = new AbortController();
try {
  const data = await Promise.race([
    fetch('/api/data'),
    delay.timeout(3000, new Error('Request timed out'), { signal: controller.signal }),
  ]);
} finally {
  controller.abort(); // clears the timer
}
```

### `delay.minimum<T>(promise: Promise<T>, ms: number): Promise<T>`

Resolves with the promise's value, but not before `ms` has passed.

## Rate Limiting

### `delay.throttle(fn, ms, options?: { leading?: boolean; trailing?: boolean })`

Invokes `fn` at most once per `ms`. With the default `trailing: true`, calls made
during the wait are coalesced into one trailing call. `ms` must be a finite number,
otherwise `throttle()` and `debounce()` throw a `DelayError` (`INVALID_TIME`); a
negative wait counts as 0.

### `delay.debounce(fn, ms, options?: { leading?: boolean; trailing?: boolean; maxWait?: number })`

Delays `fn` until `ms` have passed without another call. Returns the debounced
function with `cancel()` and `flush()`.

## Browser Utilities

```typescript
delay.nextFrame(): Promise<number>                               // requestAnimationFrame
delay.idle(options?: IdleRequestOptions): Promise<IdleDeadline>  // requestIdleCallback (setTimeout fallback)
```

`nextFrame()` rejects with `UNSUPPORTED_ENVIRONMENT` where
`requestAnimationFrame` is missing (e.g. Node.js). `waitForDOMReady()`,
`waitForWindowLoad()` and `getEnvironmentCapabilities()` are also exported.

## Batch Processing

### `delay.batch(options?: { maxBatchSize?: number; batchWindow?: number }): BatchScheduler`

Collects delays added within `batchWindow` ms (default 16) and runs equal
durations on a single timer.

```typescript
const scheduler = delay.batch({ maxBatchSize: 50 });
await Promise.all([scheduler.add(100), scheduler.add(100), scheduler.add(200)]);
scheduler.flush(); // process pending delays now
scheduler.clear(); // reject pending delays
```

## Plugin System

### `delay.use(plugin: DelayPlugin): void` / `delay.unuse(name: string): void`

```typescript
interface DelayPlugin {
  name: string;
  version: string;
  init?(delay: DelayInstance): void;               // receives the callable `delay`
  wrap?(next: DelayFunction): DelayFunction;       // intercept delays
  destroy?(): void;                                // called by delay.unuse(name)
}

type DelayFunction = (ms: number, options?: DelayOptions) => Promise<void>;
```

`wrap` hooks see `delay(ms)`, the unit helpers, `delay.for`, `delay.random` and
`delay.between`. The most recently registered plugin wraps outermost. If `init`
throws, the plugin is not registered.

```typescript
delay.use({
  name: 'tracing',
  version: '1.0.0',
  wrap: (next) => async (ms, options) => {
    console.time(`delay ${ms}`);
    try {
      await next(ms, options);
    } finally {
      console.timeEnd(`delay ${ms}`);
    }
  },
});
```

### Built-in Plugins

```typescript
import delay, { createLoggingPlugin, createMetricsPlugin, createDebugPlugin } from '@oxog/delay';

// Logs "[delay] Starting delay of 100ms" / "[delay] Delay completed in …"
delay.use(createLoggingPlugin());

// Adds delay.getMetrics(): { totalDelays, totalTime, averageDelay, minDelay, maxDelay }
delay.use(createMetricsPlugin());
await delay(100);
console.log((delay as any).getMetrics().totalDelays); // 1

// Adds delay.debug: { isDebugMode, logLevel, setLogLevel(level), log(level, message, data?) }
delay.use(createDebugPlugin());

delay.unuse('metrics'); // removes getMetrics again
```

## Error Handling

### DelayError

```typescript
import { DelayError, DelayErrorCode } from '@oxog/delay';

try {
  await delay(-1000);
} catch (error) {
  if (error instanceof DelayError) {
    console.log(error.code);    // 'NEGATIVE_DELAY'
    console.log(error.details); // { value: -1000 }
  }
}
```

### Error Codes (`DelayErrorCode`)

| Member                    | Value                     | Meaning                              |
| ------------------------- | ------------------------- | ------------------------------------ |
| `CANCELLED`               | `DELAY_CANCELLED`         | Delay was cancelled / aborted        |
| `INVALID_TIME`            | `INVALID_TIME`            | Not a finite number / invalid Date   |
| `INVALID_TIME_STRING`     | `INVALID_TIME_STRING`     | Unparseable time string              |
| `NEGATIVE_DELAY`          | `NEGATIVE_DELAY`          | Negative duration                    |
| `TIMEOUT`                 | `TIMEOUT`                 | `race()` / `timeout()` timed out     |
| `RETRY_EXHAUSTED`         | `RETRY_EXHAUSTED`         | All retry attempts failed            |
| `INVALID_OPTIONS`         | `INVALID_OPTIONS`         | Invalid options / plugin             |
| `UNSUPPORTED_ENVIRONMENT` | `UNSUPPORTED_ENVIRONMENT` | Browser API missing                  |

## TypeScript Types

All types are exported from the package root: `DelayInstance`, `DelayOptions`,
`TimeoutOptions`, `CancellableDelay`, `RetryOptions`, `RepeatOptions`,
`RepeatController`, `RandomDelayOptions`, `BatchDelayOptions`, `BatchScheduler`,
`ThrottleOptions`, `DebounceOptions`, `DelayPlugin`, `DelayFunction`,
`DelayMetrics`, `ProgressCallback`, `TimeUnit`.

---

For more examples, see the [examples directory](../examples/) in the repository.
