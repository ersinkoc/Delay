/**
 * README examples, verbatim. Every ```typescript / ```javascript block of
 * README.md is reproduced below between `README` markers (imports omitted:
 * they are hoisted to the top of this file and point at the package source)
 * and run. The drift guard at the bottom fails when a README block changes
 * without this file being updated.
 *
 * Every example runs on vitest's fake clock: hours, days and the 2030 date are
 * reached by advancing fake time, never by sleeping. Names the examples assume
 * (`fetchData`, `operation`, `document`, ...) are defined per test. Lines
 * marked `(test)` are test setup inside an example, not part of it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as api from '../../src/index';
import delay, {
  createLoggingPlugin,
  createMetricsPlugin,
  DelayError,
  DelayErrorCode,
} from '../../src/index';
import type { DelayOptions, CancellableDelay, RetryOptions } from '../../src/index';

// vitest runs from the package root
const readmePath = resolve(process.cwd(), 'README.md');
const thisFile = resolve(process.cwd(), 'tests/readme/readme-examples.test.ts');

const START = new Date(2026, 0, 15, 10, 0, 0); // local 10:00

let logs: unknown[][];

/** Runs an example to completion on the fake clock; returns the fake time it took. */
async function runOnFakeClock(example: () => Promise<void>): Promise<number> {
  const start = Date.now();
  const run = example();
  let settled = false;
  const markSettled = () => {
    settled = true;
  };
  run.then(markSettled, markSettled); // also marks a rejection as handled right away
  // Timers are added while the example runs (sequential awaits), so keep draining.
  for (let round = 0; round < 100 && !settled; round++) {
    await vi.runAllTimersAsync();
  }
  await run;
  return Date.now() - start;
}

function stubDocument(readyState: string): void {
  vi.stubGlobal('document', {
    readyState,
    querySelector: (selector: string) => (selector === '#app' ? {} : null),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('README examples (fake clock)', () => {
  it('Quick Start', async () => {
    stubDocument('complete');
    const fetch = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ url, data: 42 }),
    }));
    let cancelled: Promise<void> | undefined;

    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Basic delays
      await delay(1000);                 // 1 second
      await delay.seconds(5);            // 5 seconds
      await delay.minutes(2);            // 2 minutes

      // Human-friendly syntax
      await delay.for('5s');             // 5 seconds
      await delay.for('2m 30s');         // 2 minutes 30 seconds
      await delay.for('1h 30m');         // 1 hour 30 minutes

      // Cancellable delays
      const cancellable = delay.cancellable(5000);
      setTimeout(() => cancellable.cancel(), 1000);
      cancelled = cancellable; // (test)

      // Wait until conditions
      await delay.until(() => document.readyState === 'complete');
      await delay.until('14:30');        // Wait until the next 2:30 PM

      // Retry with backoff
      const result = await delay.retry(async () => {
        const response = await fetch('/api/data');
        if (!response.ok) throw new Error('Failed');
        return response.json();
      }, {
        attempts: 3,
        delay: 1000,
        backoff: 'exponential'
      });
      // README:end
      expect(result).toEqual({ url: '/api/data', data: 42 });
    });

    // 1s + 5s + 2m + 5s + 2m30s + 1h30m, then the wait for 14:30
    expect(new Date().getHours()).toBe(14);
    expect(new Date().getMinutes()).toBe(30);
    expect(elapsed).toBe(4.5 * 3600_000);
    await expect(cancelled).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('Basic Delays', async () => {
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Time in milliseconds
      await delay(1000);
      await delay.ms(1000);

      // Time units
      await delay.seconds(2);
      await delay.minutes(5);
      await delay.hours(1);
      await delay.days(1);
      // README:end
    });
    expect(elapsed).toBe(1000 + 1000 + 2000 + 5 * 60_000 + 3600_000 + 86_400_000);
  });

  it('Human-Friendly Time Strings', async () => {
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Simple formats
      await delay.for('500ms');
      await delay.for('2s');
      await delay.for('5m');
      await delay.for('1h');
      await delay.for('2d');

      // Compound formats
      await delay.for('1h 30m 45s');
      await delay.for('5m 30s 200ms');

      // Alternative units
      await delay.for('2 seconds');
      await delay.for('5 minutes 30 seconds');
      // README:end
    });
    const s = 1000;
    const m = 60 * s;
    const h = 60 * m;
    expect(elapsed).toBe(
      500 + 2 * s + 5 * m + h + 48 * h + (h + 30 * m + 45 * s) + (5 * m + 30 * s + 200) +
        2 * s + (5 * m + 30 * s)
    );
  });

  it('Cancellable Delays', async () => {
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Create cancellable delay
      const cancellable = delay.cancellable(5000);

      // Cancel it
      cancellable.cancel();

      // Check if cancelled
      if (cancellable.isCancelled()) {
        console.log('Delay was cancelled');
      }

      // With AbortController
      const controller = new AbortController();
      await delay(5000, { signal: controller.signal });

      // Node.js: don't keep the process alive just for this timer
      await delay(60_000, { unref: true });
      // README:end
    });
    // The cancelled delay is never awaited: no unhandled rejection (vitest would fail the run).
    expect(logs).toEqual([['Delay was cancelled']]);
    expect(elapsed).toBe(65_000);
  });

  it('Cancellable Delays: cancelling rejects with DelayError CANCELLED', async () => {
    const cancellable = delay.cancellable(5000);
    cancellable.cancel();
    await expect(cancellable).rejects.toBeInstanceOf(DelayError);
    await expect(cancellable).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });

    const controller = new AbortController();
    const pending = delay(5000, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(vi.getTimerCount()).toBe(0); // the timer is cleared
  });

  it('Conditional Delays', async () => {
    stubDocument('loading');
    let isLoading = true;
    const startedAt = Date.now();
    setTimeout(() => stubDocument('complete'), 2000); // the page finishes loading
    const reached = {
      readyState: 0,
      time14: 0,
      time9: 0,
      christmas: 0,
    };

    await runOnFakeClock(async () => {
      // README:begin
      // Wait until condition is true
      await delay.until(() => document.readyState === 'complete');
      reached.readyState = Date.now() - startedAt; // (test)
      await delay.until(() => document.querySelector('#app') !== null);

      // Wait until specific time
      await delay.until('14:30');        // 2:30 PM today/tomorrow
      reached.time14 = Date.now(); // (test)
      await delay.until('9:00 AM');      // 9:00 AM today/tomorrow
      reached.time9 = Date.now(); // (test)

      // Wait until specific date (even months ahead)
      await delay.until(new Date('2030-12-25'));
      reached.christmas = Date.now(); // (test)
      setTimeout(() => { isLoading = false; }, 3000); // (test) loading ends 3s later

      // Wait while condition is true
      await delay.while(() => isLoading);
      // README:end
    });

    expect(reached.readyState).toBe(2000); // polled every 50ms
    expect(reached.time14).toBe(new Date(2026, 0, 15, 14, 30).getTime()); // today
    expect(reached.time9).toBe(new Date(2026, 0, 16, 9, 0).getTime()); // tomorrow
    expect(reached.christmas).toBe(new Date('2030-12-25').getTime()); // years ahead, not early
    expect(Date.now()).toBe(reached.christmas + 3000);
  });

  it('Retry Mechanism', async () => {
    const fetchData = vi.fn(async () => 'data');
    const attempts: number[] = [];
    let call = 0;
    // Fails once with ECONNRESET, then succeeds (each retry() call below)
    const operation = vi.fn(async () => {
      call++;
      if (call % 2 === 1) throw new Error('read ECONNRESET');
      return 'ok';
    });
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Basic retry
      const result = await delay.retry(async () => {
        // Your async operation
        return await fetchData();
      }, {
        attempts: 3,
        delay: 1000
      });
      expect(result).toBe('data'); // (test)
      attempts.push(Date.now()); // (test)

      // Exponential backoff
      await delay.retry(operation, {
        attempts: 5,
        delay: 1000,
        backoff: 'exponential',
        backoffFactor: 2,
        maxDelay: 30000
      });

      // Custom retry condition
      await delay.retry(operation, {
        attempts: 3,
        delay: 1000,
        retryIf: (error) => error.message.includes('ECONNRESET'),
        onRetry: (error, attempt) => {
          console.log(`Retry attempt ${attempt}: ${error.message}`);
        }
      });

      // Dynamic delay function (must return a finite number >= 0)
      await delay.retry(operation, {
        attempts: 3,
        delay: (attempt) => Math.min(1000 * Math.pow(2, attempt), 10000)
      });

      // Cancellable: rejects with a DelayError (code CANCELLED) when aborted,
      // during an attempt or while waiting between attempts
      const controller = new AbortController();
      await delay.retry(operation, { attempts: 5, delay: 1000, signal: controller.signal });
      // README:end
    });
    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(8);
    expect(logs).toEqual([['Retry attempt 1: read ECONNRESET']]);
    // waits: 1000 (exponential, first retry), 1000, 2000 (2^1 * 1000), 1000
    expect(elapsed).toBe(1000 + 1000 + 2000 + 1000);
  });

  it('Retry Mechanism: aborting rejects with DelayError CANCELLED', async () => {
    const operation = vi.fn(async () => {
      throw new Error('down');
    });
    const controller = new AbortController();
    const retried = delay.retry(operation, { attempts: 5, delay: 1000, signal: controller.signal });
    await vi.advanceTimersByTimeAsync(500); // waiting between attempts
    controller.abort();
    await expect(retried).rejects.toBeInstanceOf(DelayError);
    await expect(retried).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('Repeating Delays', async () => {
    const doSomething = vi.fn(async () => {});
    // README:begin
    // Repeat every 1 second
    const controller = delay.repeat(async () => {
      console.log('Executing...');
      await doSomething();
    }, 1000);
    await vi.advanceTimersByTimeAsync(2500); // (test) runs at 0, 1s and 2s

    // Control execution
    controller.pause();
    await vi.advanceTimersByTimeAsync(2000); // (test) paused: no runs
    expect(doSomething).toHaveBeenCalledTimes(3); // (test)
    controller.resume();
    await vi.advanceTimersByTimeAsync(1000); // (test) runs again
    expect(doSomething).toHaveBeenCalledTimes(4); // (test)
    controller.stop();

    // Check status
    console.log(controller.isPaused());
    console.log(controller.isStopped());
    // README:end
    await vi.advanceTimersByTimeAsync(5000);
    expect(doSomething).toHaveBeenCalledTimes(4); // stopped
    expect(vi.getTimerCount()).toBe(0);
    expect(logs).toEqual([
      ['Executing...'],
      ['Executing...'],
      ['Executing...'],
      ['Executing...'],
      [false],
      [true],
    ]);
  });

  it('Progress Tracking', async () => {
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      await delay(10000, {
        onProgress: (elapsed, total) => {
          const percent = (elapsed / total) * 100;
          console.log(`Progress: ${percent.toFixed(1)}%`);
        },
        progressInterval: 500  // Update every 500ms
      });
      // README:end
    });
    expect(elapsed).toBe(10000);
    const expected = Array.from({ length: 21 }, (_, i) => [`Progress: ${(i * 5).toFixed(1)}%`]);
    expect(logs).toEqual(expected);
  });

  it('Randomization', async () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValueOnce(1); // largest jitter
    random.mockReturnValueOnce(0); // smallest value in range
    const times: number[] = [];
    let last = Date.now();
    const mark = () => {
      times.push(Date.now() - last);
      last = Date.now();
    };
    await runOnFakeClock(async () => {
      // README:begin
      // Add jitter (±10% randomization)
      await delay.random(1000, { jitter: 0.1 });
      mark(); // (test)

      // Random delay between min and max
      await delay.between(500, 1500);
      mark(); // (test)
      // README:end
    });
    expect(times[0]).toBeGreaterThanOrEqual(1000);
    expect(times[0]).toBeLessThanOrEqual(1100);
    expect(times[1]).toBe(500);

    random.mockReturnValueOnce(0);
    expect(await runOnFakeClock(() => delay.random(1000, { jitter: 0.1 }))).toBe(900);
    random.mockReturnValueOnce(0.999999);
    expect(await runOnFakeClock(() => delay.between(500, 1500))).toBeLessThanOrEqual(1500);
  });

  it('Promise Utilities', async () => {
    const fetchUserData = () => delay(800).then(() => ({ source: 'api' }));
    const fetchCachedData = () => delay(100).then(() => ({ source: 'cache' }));
    const quickOperation = () => Promise.resolve('quick');
    const doWork = vi.fn(() => delay(200).then(() => 'work'));
    let raced: unknown;
    let atLeast: unknown;
    let tookMinimum = 0;
    const elapsed = await runOnFakeClock(async () => {
      // README:begin
      // Race with timeout
      const result = await delay.race([
        fetchUserData(),
        fetchCachedData()
      ], 5000, new Error('Operation timed out'));
      raced = result; // (test)

      // Ensure minimum execution time
      const minimumStart = Date.now(); // (test)
      const atLeastOneSecond = await delay.minimum(
        quickOperation(),
        1000  // Ensure it takes at least 1 second
      );
      tookMinimum = Date.now() - minimumStart; // (test)
      atLeast = atLeastOneSecond; // (test)

      // Create timeout promise (pass a signal so the timer can be cleared afterwards)
      const controller = new AbortController();
      try {
        await Promise.race([
          doWork(),
          delay.timeout(5000, new Error('Custom timeout'), { signal: controller.signal })
        ]);
      } finally {
        controller.abort(); // clears the pending timeout timer
      }
      expect(vi.getTimerCount()).toBe(0); // (test) the user-data fetch ended long ago
      // README:end
    });
    expect(raced).toEqual({ source: 'cache' });
    expect(atLeast).toBe('quick');
    expect(tookMinimum).toBe(1000);
    expect(doWork).toHaveBeenCalledTimes(1);
    expect(elapsed).toBe(100 + 1000 + 200);
  });

  it('Promise Utilities: the timeouts reject with the given errors', async () => {
    const slow = delay(8000);
    const raced = delay.race([slow], 5000, new Error('Operation timed out'));
    const timeout = delay.timeout(5000, new Error('Custom timeout'));
    const settled = Promise.allSettled([raced, timeout]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await settled).toEqual([
      { status: 'rejected', reason: new Error('Operation timed out') },
      { status: 'rejected', reason: new Error('Custom timeout') },
    ]);
    await vi.runAllTimersAsync();
  });

  it('High-Precision Timing', async () => {
    // The busy-wait spins on performance.now(); let each call take 1µs of fake time.
    const fakeNow = performance.now.bind(performance);
    let spin = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => fakeNow() + (spin += 0.001));
    let precise = 0;
    let batched = 0;
    await runOnFakeClock(async () => {
      // README:begin
      // High-precision timing (busy-waits the last few milliseconds)
      const t0 = performance.now(); // (test)
      await delay.precise(1000);
      precise = performance.now() - t0; // (test)

      // Batch multiple delays for efficiency
      const scheduler = delay.batch({ maxBatchSize: 50 });
      const promises = [
        scheduler.add(100),
        scheduler.add(100),
        scheduler.add(200)
      ];
      const t1 = Date.now(); // (test)
      await Promise.all(promises);
      batched = Date.now() - t1; // (test)
      // README:end
    });
    expect(precise).toBeGreaterThanOrEqual(1000);
    expect(precise).toBeLessThan(1001);
    expect(batched).toBe(16 + 200); // one 16ms batch window, then the longest delay
  });

  it('Rate Limiting', async () => {
    const saveData = vi.fn();
    const performSearch = vi.fn((query: string) => query);
    // README:begin
    // Throttle function calls
    const throttledSave = delay.throttle(saveData, 1000);
    throttledSave();  // Executes immediately
    expect(saveData).toHaveBeenCalledTimes(1); // (test)
    throttledSave();  // Coalesced: runs once when the 1s window ends (trailing call)
    await vi.advanceTimersByTimeAsync(999); // (test)
    expect(saveData).toHaveBeenCalledTimes(1); // (test)
    await vi.advanceTimersByTimeAsync(1); // (test)
    expect(saveData).toHaveBeenCalledTimes(2); // (test)

    // Debounce function calls
    const debouncedSearch = delay.debounce(performSearch, 300);
    debouncedSearch('query1');  // Cancelled
    debouncedSearch('query2');  // Cancelled
    debouncedSearch('query3');  // Executes after 300ms (or right away with flush())
    expect(performSearch).not.toHaveBeenCalled(); // (test)

    // Run the pending call now, or drop it
    debouncedSearch.flush();    // performSearch('query3') runs immediately
    expect(performSearch.mock.calls).toEqual([['query3']]); // (test)
    debouncedSearch.cancel();   // nothing is pending any more
    // README:end
    await vi.advanceTimersByTimeAsync(1000);
    expect(performSearch.mock.calls).toEqual([['query3']]);
    expect(saveData).toHaveBeenCalledTimes(2);

    // Without flush(), the last call runs 300ms after it was made; cancel() drops it.
    debouncedSearch('a');
    debouncedSearch('b');
    await vi.advanceTimersByTimeAsync(299);
    expect(performSearch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(performSearch).toHaveBeenLastCalledWith('b');
    debouncedSearch('c');
    debouncedSearch.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(performSearch.mock.calls).toEqual([['query3'], ['b']]);
  });

  it('Browser Utilities (browser: requestAnimationFrame stubbed)', async () => {
    stubDocument('complete');
    // A browser paints every ~16ms; Node.js has no requestAnimationFrame (see below)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(performance.now()), 16)
    );
    let frame: number | undefined;
    let idle: IdleDeadline | undefined;
    await runOnFakeClock(async () => {
      // README:begin
      // Wait for next animation frame
      const timestamp = await delay.nextFrame();

      // Wait for idle time
      const deadline = await delay.idle({ timeout: 5000 });

      // Wait for DOM ready
      await delay.until(() => document.readyState === 'complete');
      // README:end
      frame = timestamp;
      idle = deadline;
    });
    expect(frame).toBe(16);
    // No requestIdleCallback in Node.js: idle() falls back to a timer-based deadline
    expect(idle?.didTimeout).toBe(false);
    expect(typeof idle?.timeRemaining()).toBe('number');
  });

  it('Browser Utilities: nextFrame() without requestAnimationFrame rejects', async () => {
    await expect(delay.nextFrame()).rejects.toMatchObject({
      code: DelayErrorCode.UNSUPPORTED_ENVIRONMENT,
    });
  });

  it('Plugin System', async () => {
    let completed = false;
    await runOnFakeClock(async () => {
      // README:begin
      // Use built-in plugins
      delay.use(createLoggingPlugin());   // logs every delay
      delay.use(createMetricsPlugin());   // adds delay.getMetrics()

      await delay(100);
      // @ts-expect-error JavaScript example: getMetrics() is added at runtime // (test)
      console.log(delay.getMetrics().totalDelays); // 1

      delay.unuse('logging');             // unregister (calls the plugin's destroy())

      // Create custom plugin
      const customPlugin = {
        name: 'custom',
        version: '1.0.0',
        // @ts-expect-error JavaScript example: untyped parameter // (test)
        init(delayInstance) {
          // Enhance delay instance (this is the same `delay` function you imported)
          delayInstance.customMethod = () => {
            console.log('Custom functionality');
          };
        },
        // Optional: intercept delay(), the unit helpers, for(), random() and between()
        // @ts-expect-error JavaScript example: untyped parameter // (test)
        wrap(next) {
          // @ts-expect-error JavaScript example: untyped parameters // (test)
          return (ms, options) => next(ms, options);
        }
      };

      delay.use(customPlugin);
      // README:end
      completed = true;
    });
    expect(completed).toBe(true);
    const custom = delay as unknown as { customMethod(): void; getMetrics(): unknown };
    custom.customMethod();
    expect(logs).toEqual([
      ['[delay] Starting delay of 100ms'],
      [expect.stringMatching(/^\[delay\] Delay completed in \d+(\.\d+)?ms \(target: 100ms\)$/)],
      [1],
      ['[delay] Logging plugin destroyed'],
      ['Custom functionality'],
    ]);
    // The custom wrap() runs around every plain delay
    expect(await runOnFakeClock(() => delay.seconds(1))).toBe(1000);

    delay.unuse('custom');
    delay.unuse('metrics');
    delete (delay as unknown as Record<string, unknown>)['customMethod'];
    expect('getMetrics' in delay).toBe(false);
  });

  it('Error Handling', async () => {
    /* eslint-disable @typescript-eslint/no-unused-expressions */
    // README:begin
    try {
      await delay(-100);  // Invalid negative delay
    } catch (error) {
      if (error instanceof DelayError) {
        console.log(error.code);     // DelayErrorCode.NEGATIVE_DELAY
        console.log(error.details);  // { value: -100 }
      }
    }

    // Error codes
    DelayErrorCode.CANCELLED        // Delay was cancelled
    DelayErrorCode.INVALID_TIME     // Invalid time value
    DelayErrorCode.INVALID_TIME_STRING  // Invalid time string format
    DelayErrorCode.NEGATIVE_DELAY   // Negative delay value
    DelayErrorCode.TIMEOUT          // Operation timed out
    DelayErrorCode.RETRY_EXHAUSTED  // Retry attempts exhausted
    DelayErrorCode.INVALID_OPTIONS  // Invalid options provided
    DelayErrorCode.UNSUPPORTED_ENVIRONMENT  // Feature not supported
    // README:end
    /* eslint-enable @typescript-eslint/no-unused-expressions */
    expect(logs).toEqual([[DelayErrorCode.NEGATIVE_DELAY], [{ value: -100 }]]);
    expect(Object.keys(DelayErrorCode)).toEqual([
      'CANCELLED',
      'INVALID_TIME',
      'INVALID_TIME_STRING',
      'NEGATIVE_DELAY',
      'TIMEOUT',
      'RETRY_EXHAUSTED',
      'INVALID_OPTIONS',
      'UNSUPPORTED_ENVIRONMENT',
    ]);
  });

  it('Error Handling: invalid input rejects, never throws synchronously', async () => {
    let promise: Promise<void> | undefined;
    expect(() => {
      promise = delay(-100);
    }).not.toThrow();
    await expect(promise).rejects.toMatchObject({ code: DelayErrorCode.NEGATIVE_DELAY });
    await expect(delay.for('nonsense')).rejects.toMatchObject({
      code: DelayErrorCode.INVALID_TIME_STRING,
    });
    await expect(delay.until('25:00')).rejects.toBeInstanceOf(DelayError);
  });

  it('TypeScript Support', async () => {
    let typed: CancellableDelay | undefined;
    await runOnFakeClock(async () => {
      // README:begin
      const options: DelayOptions = {
        signal: new AbortController().signal,
        onProgress: (elapsed, total) => console.log(`${elapsed}/${total}`)
      };

      const cancellable: CancellableDelay = delay.cancellable(1000, options);
      // README:end
      typed = cancellable;
      await cancellable;
    });
    expect(typed?.isCancelled()).toBe(false);
    expect(logs).toEqual(
      Array.from({ length: 11 }, (_, i) => [`${i * 100}/1000`])
    );
    // RetryOptions is imported by the README block too
    const retryOptions: RetryOptions = { attempts: 1, delay: 0 };
    expect(retryOptions.attempts).toBe(1);
  });
});

function readmeBlocks(): string[] {
  const readme = readFileSync(readmePath, 'utf8');
  return [...readme.matchAll(/```(?:ts|typescript|js|javascript)\n([\s\S]*?)```/g)].map(
    (m) => m[1] as string
  );
}

describe('README imports', () => {
  it('every name a README block imports is exported by the package', () => {
    const typeOnly = new Set(['DelayOptions', 'CancellableDelay', 'RetryOptions']);
    const index = readFileSync(resolve(process.cwd(), 'src/index.ts'), 'utf8');
    const imported: string[] = [];
    for (const block of readmeBlocks()) {
      for (const m of block.matchAll(/^import delay(?:, \{([^}]*)\})? from '@oxog\/delay';$/gm)) {
        imported.push(...(m[1] ?? '').split(',').map((n) => n.trim()).filter(Boolean));
      }
    }
    expect(imported).toEqual([
      'createLoggingPlugin',
      'createMetricsPlugin',
      'DelayOptions',
      'CancellableDelay',
      'RetryOptions',
    ]);
    for (const block of readmeBlocks()) {
      for (const m of block.matchAll(/^import \{([^}]*)\} from '@oxog\/delay';$/gm)) {
        imported.push(...(m[1] as string).split(',').map((n) => n.trim()));
      }
    }
    for (const name of imported) {
      if (typeOnly.has(name)) {
        // types: imported by this file from the package entry (checked by tsc)
        expect(index, name).toMatch(new RegExp(`^  ${name},$`, 'm'));
      } else {
        expect((api as Record<string, unknown>)[name], name).toBeDefined();
      }
    }
    expect(api.default).toBe(delay);
  });
});

describe('README drift guard', () => {
  it('every README example is reproduced verbatim in this file', () => {
    const source = readFileSync(thisFile, 'utf8');
    const normalize = (code: string) => code.replace(/\s+/g, ' ').trim();
    // lines marked "(test)" are setup inside an example, not part of it
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map(
      (m) => normalize((m[1] as string).replace(/^.*\/\/ \(test\).*\n/gm, ''))
    );
    const blocks = readmeBlocks();
    for (const block of blocks) {
      const code = normalize(block.replace(/^import .*\n/gm, ''));
      expect(reproduced, code.slice(0, 60)).toContain(code);
    }
    expect(blocks).toHaveLength(16);
    expect(reproduced).toHaveLength(16);
  });
});
