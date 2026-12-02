import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
/**
 * Regression tests for the 1.1.0 hardening pass. Each block pins a defect that
 * was reproducible against the published 1.0.3 build (and the unreleased source).
 */
import delay, {
  DelayError,
  DelayErrorCode,
  addJitter,
  createBasicDelay,
  createCancellableDelay,
  createDebugPlugin,
  createLoggingPlugin,
  createMetricsPlugin,
  parseTimeString,
  PluginManager,
  randomBetween,
  retryDelay,
  createRepeatDelay,
  type DelayPlugin,
  type DelayInstance,
} from '../../src/index';
import { MAX_TIMEOUT_MS, setLongTimeout } from '../../src/utils/timer';
import { createTimeoutPromise, raceWithTimeout } from '../../src/utils/promise';
import { getError } from '../helpers/get-error';
import { promiseState } from '../helpers/promise-state';

const flushMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('timers longer than the 32-bit setTimeout limit', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('setLongTimeout chains timers instead of firing early', () => {
    const fn = vi.fn();
    setLongTimeout(fn, MAX_TIMEOUT_MS * 2 + 10);
    vi.advanceTimersByTime(MAX_TIMEOUT_MS * 2 + 9);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('setLongTimeout can be cleared while waiting on a later chunk', () => {
    const fn = vi.fn();
    const handle = setLongTimeout(fn, MAX_TIMEOUT_MS + 1000);
    vi.advanceTimersByTime(MAX_TIMEOUT_MS + 1);
    handle.clear();
    handle.clear();
    vi.advanceTimersByTime(MAX_TIMEOUT_MS);
    expect(fn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('delay(2^31) resolves only after the full duration', async () => {
    const promise = createBasicDelay(2 ** 31);
    vi.advanceTimersByTime(MAX_TIMEOUT_MS);
    expect(await promiseState(promise)).toBe('pending');
    vi.advanceTimersByTime(1);
    expect(await promiseState(promise)).toBe('resolved');
  });

  it('delay.days(30) does not resolve after a few milliseconds', async () => {
    const promise = delay.days(30);
    vi.advanceTimersByTime(1000);
    expect(await promiseState(promise)).toBe('pending');
    vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000);
    expect(await promiseState(promise)).toBe('resolved');
  });

  it('delay.until(date a month away) waits for the date', async () => {
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const promise = delay.until(new Date('2026-02-01T00:00:00Z'));
    vi.advanceTimersByTime(60_000);
    expect(await promiseState(promise)).toBe('pending');
  });

  it('race() with a long timeout does not time out immediately', async () => {
    const never = new Promise<string>(() => undefined);
    const promise = raceWithTimeout([never], 2 ** 31);
    await Promise.resolve();
    vi.advanceTimersByTime(10);
    expect(await promiseState(promise)).toBe('pending');
  });

  it('timeout() with a long duration does not reject immediately', async () => {
    const promise = createTimeoutPromise(2 ** 31);
    promise.catch(() => undefined);
    vi.advanceTimersByTime(10);
    expect(await promiseState(promise)).toBe('pending');
    vi.advanceTimersByTime(2 ** 31);
    expect(await promiseState(promise)).toBe('rejected');
  });

  it('repeat() with an interval above the limit does not spin every 1ms', async () => {
    const fn = vi.fn();
    const controller = createRepeatDelay(fn, 2 ** 31);
    await Promise.resolve();
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    await Promise.resolve();
    expect(fn).toHaveBeenCalledTimes(1);
    controller.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('promise-returning APIs reject instead of throwing synchronously', () => {
  const cases: Array<[string, () => Promise<unknown>, DelayErrorCode]> = [
    ['delay(-1)', () => delay(-1), DelayErrorCode.NEGATIVE_DELAY],
    ['delay(NaN)', () => delay(NaN), DelayErrorCode.INVALID_TIME],
    ['delay(Infinity)', () => delay(Infinity), DelayErrorCode.INVALID_TIME],
    ['delay.seconds(-1)', () => delay.seconds(-1), DelayErrorCode.NEGATIVE_DELAY],
    ['delay.for("nope")', () => delay.for('nope'), DelayErrorCode.INVALID_TIME_STRING],
    ['delay.until("25:00")', () => delay.until('25:00'), DelayErrorCode.INVALID_TIME_STRING],
    ['delay.until(Invalid Date)', () => delay.until(new Date('nope')), DelayErrorCode.INVALID_TIME],
    ['delay.cancellable(-1)', () => delay.cancellable(-1), DelayErrorCode.NEGATIVE_DELAY],
    [
      'delay.random(100, {jitter: 2})',
      () => delay.random(100, { jitter: 2 }),
      DelayErrorCode.INVALID_OPTIONS,
    ],
    ['delay.between(10, 1)', () => delay.between(10, 1), DelayErrorCode.INVALID_OPTIONS],
    ['delay.precise(-5)', () => delay.precise(-5), DelayErrorCode.NEGATIVE_DELAY],
    ['delay.precise(NaN)', () => delay.precise(NaN), DelayErrorCode.INVALID_TIME],
    ['delay.race([], -1)', () => delay.race([], -1), DelayErrorCode.NEGATIVE_DELAY],
    ['delay.timeout(NaN)', () => delay.timeout(NaN), DelayErrorCode.INVALID_TIME],
    ['delay.nextFrame() in Node', () => delay.nextFrame(), DelayErrorCode.UNSUPPORTED_ENVIRONMENT],
  ];

  it.each(cases)('%s returns a rejected promise', async (_name, call, code) => {
    let promise: Promise<unknown> | undefined;
    expect(() => {
      promise = call();
    }).not.toThrow();
    expect(promise).toBeInstanceOf(Promise);
    const error = await getError(() => promise);
    expect(error).toBeInstanceOf(DelayError);
    expect((error as DelayError).code).toBe(code);
  });

  it('rejects for a non-positive progressInterval instead of spinning', async () => {
    const error = await getError(() =>
      createBasicDelay(100, { onProgress: () => undefined, progressInterval: 0 })
    );
    expect((error as DelayError).code).toBe(DelayErrorCode.INVALID_OPTIONS);
  });
});

describe('cancellation and timer cleanup', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const countListeners = (signal: AbortSignal): { readonly count: number } => {
    const state = { count: 0 };
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = ((...args: Parameters<AbortSignal['addEventListener']>) => {
      state.count++;
      return add(...args);
    }) as AbortSignal['addEventListener'];
    signal.removeEventListener = ((...args: Parameters<AbortSignal['removeEventListener']>) => {
      state.count--;
      return remove(...args);
    }) as AbortSignal['removeEventListener'];
    return state;
  };

  it.each([0, 50])('removes its abort listener after a %ims delay resolves', async (ms) => {
    const controller = new AbortController();
    const listeners = countListeners(controller.signal);
    for (let i = 0; i < 3; i++) {
      const promise = delay(ms, { signal: controller.signal });
      vi.advanceTimersByTime(ms);
      await promise;
    }
    expect(listeners.count).toBe(0);
  });

  it('rejects with the same DelayError whether the signal aborts before or during the delay', async () => {
    const before = new AbortController();
    before.abort('stop');
    const e1 = await getError(() => delay(100, { signal: before.signal }));

    const during = new AbortController();
    const promise = delay(100, { signal: during.signal });
    during.abort('stop');
    const e2 = await getError(() => promise);

    for (const error of [e1, e2]) {
      expect(error).toBeInstanceOf(DelayError);
      expect((error as DelayError).code).toBe(DelayErrorCode.CANCELLED);
      expect((error as DelayError).message).toBe('Delay was cancelled');
      expect((error as DelayError).details).toEqual({ reason: 'stop' });
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the main timer and the progress interval on abort', async () => {
    const controller = new AbortController();
    const promise = delay(1000, { signal: controller.signal, onProgress: () => undefined });
    expect(vi.getTimerCount()).toBe(2);
    controller.abort();
    await expect(promise).rejects.toThrow('Delay was cancelled');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a throwing onProgress rejects the delay and leaks no timers', async () => {
    const boom = new Error('progress failed');
    let calls = 0;
    const promise = createBasicDelay(1000, {
      progressInterval: 100,
      onProgress: () => {
        calls++;
        if (calls === 2) throw boom;
      },
    });
    vi.advanceTimersByTime(100);
    await expect(promise).rejects.toBe(boom);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(calls).toBe(2);
  });

  it('a throwing initial onProgress call rejects without leaking the interval', async () => {
    const promise = createBasicDelay(1000, {
      onProgress: () => {
        throw new Error('first call');
      },
    });
    await expect(promise).rejects.toThrow('first call');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancel() after the delay resolved does not mark it cancelled', async () => {
    const cancellable = createCancellableDelay(10);
    vi.advanceTimersByTime(10);
    await cancellable;
    cancellable.cancel();
    expect(cancellable.isCancelled()).toBe(false);
  });

  it('cancellable() honours an already-aborted outer signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const cancellable = createCancellableDelay(1000, { signal: controller.signal });
    await expect(cancellable).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(cancellable.isCancelled()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('timeout() can be cancelled with a signal, clearing its timer', async () => {
    const controller = new AbortController();
    const promise = delay.timeout(5000, undefined, { signal: controller.signal });
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('timeout() rejects immediately for an already-aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      delay.timeout(5000, undefined, { signal: controller.signal })
    ).rejects.toMatchObject({
      code: DelayErrorCode.CANCELLED,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('timeout() rejects with the custom error and removes its abort listener', async () => {
    const controller = new AbortController();
    const listeners = countListeners(controller.signal);
    const custom = new Error('custom');
    const promise = delay.timeout(100, custom, { signal: controller.signal });
    vi.advanceTimersByTime(100);
    await expect(promise).rejects.toBe(custom);
    expect(listeners.count).toBe(0);
  });

  it('race() clears its timer when a promise wins', async () => {
    const result = await delay.race([Promise.resolve('fast')], 5000);
    expect(result).toBe('fast');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('while()/until(fn) honour unref and clean up', async () => {
    let ready = false;
    const promise = delay.until(() => ready, { unref: true });
    vi.advanceTimersByTime(100);
    ready = true;
    vi.advanceTimersByTime(50);
    await promise;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('unref option (real Node timers)', () => {
  it('delay(ms, { unref: true }) does not keep the event loop alive', async () => {
    const spy = vi.spyOn(global, 'setTimeout');
    const controller = new AbortController();
    const promise = delay(60_000, { unref: true, signal: controller.signal });
    const timer = spy.mock.results[spy.mock.results.length - 1]?.value as NodeJS.Timeout;
    spy.mockRestore();
    expect(timer.hasRef()).toBe(false);
    controller.abort();
    await expect(promise).rejects.toThrow(DelayError);
  });

  it('timers stay referenced by default', async () => {
    const spy = vi.spyOn(global, 'setTimeout');
    const controller = new AbortController();
    const promise = delay(60_000, { signal: controller.signal });
    const timer = spy.mock.results[spy.mock.results.length - 1]?.value as NodeJS.Timeout;
    spy.mockRestore();
    expect(timer.hasRef()).toBe(true);
    controller.abort();
    await expect(promise).rejects.toThrow(DelayError);
  });

  it('timeout(ms, err, { unref: true }) and repeat(..., { unref: true }) unref their timers', async () => {
    const spy = vi.spyOn(global, 'setTimeout');
    const controller = new AbortController();
    const timeout = delay.timeout(60_000, undefined, { unref: true, signal: controller.signal });
    const timeoutTimer = spy.mock.results[spy.mock.results.length - 1]?.value as NodeJS.Timeout;
    const repeat = delay.repeat(() => undefined, 60_000, { unref: true });
    await Promise.resolve();
    await Promise.resolve();
    const repeatTimer = spy.mock.results[spy.mock.results.length - 1]?.value as NodeJS.Timeout;
    spy.mockRestore();
    expect(timeoutTimer.hasRef()).toBe(false);
    expect(repeatTimer.hasRef()).toBe(false);
    repeat.stop();
    controller.abort();
    await expect(timeout).rejects.toThrow(DelayError);
  });

  it('delay(2^31) still pending after 30ms with real timers', async () => {
    const controller = new AbortController();
    const promise = delay(2 ** 31, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(await promiseState(promise)).toBe('pending');
    controller.abort();
    await expect(promise).rejects.toThrow(DelayError);
  });
});

describe('unhandled rejections', () => {
  let unhandled: unknown[];
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled = [];
    process.on('unhandledRejection', onUnhandled);
  });
  afterEach(() => {
    process.off('unhandledRejection', onUnhandled);
  });

  it('README cancellable example (cancel without a handler) does not raise an unhandled rejection', async () => {
    const cancellable = delay.cancellable(5000);
    cancellable.cancel();
    await flushMacrotask();
    await flushMacrotask();
    expect(unhandled).toEqual([]);
    // Awaiting it still reports the cancellation.
    await expect(cancellable).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
  });

  it('race(): a promise rejecting after the timeout won is not unhandled', async () => {
    let rejectLate: (error: Error) => void = () => undefined;
    const late = new Promise<string>((_, reject) => {
      rejectLate = reject;
    });
    await expect(delay.race([late], 5)).rejects.toMatchObject({ code: DelayErrorCode.TIMEOUT });
    rejectLate(new Error('late failure'));
    await flushMacrotask();
    await flushMacrotask();
    expect(unhandled).toEqual([]);
  });
});

describe('human-readable duration strings', () => {
  it.each([
    ['1h 30m', 5_400_000],
    ['1h30m', 5_400_000],
    ['1h, 30m', 5_400_000],
    ['2 seconds', 2000],
    ['5 minutes 30 seconds', 330_000],
    ['  1.5s  ', 1500],
    ['250', 250],
    ['1d 2h', 93_600_000],
  ])('parses %j as %i ms', (input, expected) => {
    expect(parseTimeString(input)).toBe(expected);
  });

  it.each(['-5s', '5s garbage', 'abc 1m xyz', '1.2.3s', '5s!', 's5', '', '   ', '1h - 30m'])(
    'rejects %j instead of silently ignoring part of it',
    (input) => {
      expect(() => parseTimeString(input)).toThrow(
        expect.objectContaining({ code: DelayErrorCode.INVALID_TIME_STRING })
      );
    }
  );

  it('rejects values that overflow to Infinity', () => {
    expect(() => parseTimeString(`${'9'.repeat(400)}d`)).toThrow(
      expect.objectContaining({ code: DelayErrorCode.INVALID_TIME_STRING })
    );
  });

  it('handles long hostile input in linear time', () => {
    const inputs = [
      `${' '.repeat(100_000)}x`,
      `${'1'.repeat(100_000)}!`,
      `${'1s '.repeat(30_000)}!`,
      `${', '.repeat(50_000)}1`,
    ];
    const start = Date.now();
    for (const input of inputs) {
      expect(() => parseTimeString(input)).toThrow(DelayError);
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('retry options and backoff', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    ['NaN', NaN],
    ['2.5', 2.5],
    ['0', 0],
    ['-1', -1],
  ])('rejects attempts=%s before calling the function', async (_label, attempts) => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    const error = await getError(() => retryDelay(fn, { attempts, delay: 0 }));
    expect((error as DelayError).code).toBe(DelayErrorCode.INVALID_OPTIONS);
    expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    [{ delay: NaN }, DelayErrorCode.INVALID_TIME],
    [{ delay: Infinity }, DelayErrorCode.INVALID_TIME],
    [{ delay: 10, backoffFactor: 0 }, DelayErrorCode.INVALID_OPTIONS],
    [{ delay: 10, backoffFactor: NaN }, DelayErrorCode.INVALID_OPTIONS],
    [{ delay: 10, maxDelay: -1 }, DelayErrorCode.INVALID_OPTIONS],
    [{ delay: 10, maxDelay: NaN }, DelayErrorCode.INVALID_OPTIONS],
  ])('rejects invalid timing options %j', async (options, code) => {
    const error = await getError(() => retryDelay(() => 1, { attempts: 2, ...options }));
    expect((error as DelayError).code).toBe(code);
  });

  it('makes exactly `attempts` calls and waits the capped exponential backoff between them', async () => {
    const callTimes: number[] = [];
    const start = Date.now();
    const fn = vi.fn(() => {
      callTimes.push(Date.now() - start);
      throw new Error('boom');
    });
    const promise = retryDelay(fn, {
      attempts: 5,
      delay: 100,
      backoff: 'exponential',
      backoffFactor: 2,
      maxDelay: 300,
    });
    promise.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    const error = await getError(() => promise);
    expect((error as DelayError).code).toBe(DelayErrorCode.RETRY_EXHAUSTED);
    expect(fn).toHaveBeenCalledTimes(5);
    // waits: 100, 200, 300 (capped from 400), 300 (capped from 800)
    expect(callTimes).toEqual([0, 100, 300, 600, 900]);
  });

  it('accepts attempts: Infinity and stops on success', async () => {
    let calls = 0;
    const promise = retryDelay(
      () => {
        calls++;
        if (calls < 4) throw new Error('not yet');
        return 'done';
      },
      { attempts: Infinity, delay: 10 }
    );
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toBe('done');
    expect(calls).toBe(4);
  });
});

describe('jitter and random bounds', () => {
  afterEach(() => vi.restoreAllMocks());

  it('addJitter stays within ms ± ms*jitter', () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValue(0);
    expect(addJitter(1000, 0.1)).toBe(900);
    random.mockReturnValue(0.999999);
    const high = addJitter(1000, 0.1);
    expect(high).toBeLessThan(1100);
    expect(high).toBeGreaterThan(1099);
    random.mockReturnValue(0);
    expect(addJitter(1000, 1)).toBe(0);
  });

  it.each([NaN, -0.1, 1.1, '0.5' as unknown as number])('addJitter rejects jitter %p', (jitter) => {
    expect(() => addJitter(1000, jitter)).toThrow(
      expect.objectContaining({ code: DelayErrorCode.INVALID_OPTIONS })
    );
  });

  it.each([
    [NaN, 10],
    [0, Infinity],
    [0, NaN],
  ])('randomBetween(%p, %p) is rejected', (min, max) => {
    expect(() => randomBetween(min, max)).toThrow(
      expect.objectContaining({ code: DelayErrorCode.INVALID_TIME })
    );
  });
});

describe('plugin system on the real delay instance', () => {
  let logSpy: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    for (const name of [
      'logging',
      'metrics',
      'debug',
      'custom',
      'outer',
      'inner',
      'broken-destroy',
    ]) {
      try {
        delay.unuse(name);
      } catch {
        /* not registered */
      }
    }
    logSpy.mockRestore();
    vi.useRealTimers();
  });

  it('createLoggingPlugin() registers and logs real delays (it threw "delay.bind is not a function")', async () => {
    expect(() => delay.use(createLoggingPlugin())).not.toThrow();
    const promise = delay(100);
    vi.advanceTimersByTime(100);
    await promise;
    expect(logSpy).toHaveBeenCalledWith('[delay] Starting delay of 100ms');
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^\[delay\] Delay completed in \d+ms \(target: 100ms\)$/)
    );

    // Unit helpers and string durations go through the same pipeline.
    logSpy.mockClear();
    const seconds = delay.seconds(1);
    const forPromise = delay.for('2s');
    vi.advanceTimersByTime(2000);
    await Promise.all([seconds, forPromise]);
    expect(logSpy).toHaveBeenCalledWith('[delay] Starting delay of 1000ms');
    expect(logSpy).toHaveBeenCalledWith('[delay] Starting delay of 2000ms');

    delay.unuse('logging');
    logSpy.mockClear();
    const after = delay(10);
    vi.advanceTimersByTime(10);
    await after;
    expect(logSpy).toHaveBeenCalledTimes(0);
  });

  it('createMetricsPlugin() exposes delay.getMetrics() and counts delays', async () => {
    delay.use(createMetricsPlugin());
    const withMetrics = delay as DelayInstance & { getMetrics(): Record<string, number> };
    expect(typeof withMetrics.getMetrics).toBe('function');

    const a = delay(100);
    const b = delay(300);
    await vi.advanceTimersByTimeAsync(100);
    await a;
    await vi.advanceTimersByTimeAsync(200);
    await b;

    const metrics = withMetrics.getMetrics();
    expect(metrics['totalDelays']).toBe(2);
    expect(metrics['minDelay']).toBe(100);
    expect(metrics['maxDelay']).toBe(300);
    expect(metrics['averageDelay']).toBe(200);

    delay.unuse('metrics');
    expect((delay as unknown as Record<string, unknown>)['getMetrics']).toBeUndefined();
  });

  it('metrics average only counts delays that completed', async () => {
    delay.use(createMetricsPlugin());
    const controller = new AbortController();
    const cancelled = delay(1000, { signal: controller.signal });
    controller.abort();
    await expect(cancelled).rejects.toThrow(DelayError);
    const done = delay(100);
    vi.advanceTimersByTime(100);
    await done;
    const metrics = (delay as unknown as { getMetrics(): Record<string, number> }).getMetrics();
    expect(metrics['totalDelays']).toBe(2);
    expect(metrics['averageDelay']).toBe(100);
  });

  it('createDebugPlugin() exposes delay.debug and removes it on unuse', () => {
    delay.use(createDebugPlugin());
    expect((delay as unknown as Record<string, unknown>)['debug']).toMatchObject({
      isDebugMode: true,
    });
    delay.unuse('debug');
    expect((delay as unknown as Record<string, unknown>)['debug']).toBeUndefined();
  });

  it('README custom plugin: init receives the callable delay instance', () => {
    let received: unknown;
    delay.use({
      name: 'custom',
      version: '1.0.0',
      init(instance: DelayInstance) {
        received = instance;
        (instance as unknown as Record<string, unknown>)['customMethod'] = () => 'custom';
      },
    });
    expect(received).toBe(delay);
    expect((delay as unknown as { customMethod(): string }).customMethod()).toBe('custom');
    delete (delay as unknown as Record<string, unknown>)['customMethod'];
  });

  it('wrap hooks compose with the last registered plugin outermost', async () => {
    const order: string[] = [];
    const tracer = (name: string): DelayPlugin => ({
      name,
      version: '1.0.0',
      wrap: (next) => async (ms, options) => {
        order.push(`${name}:before`);
        await next(ms, options);
        order.push(`${name}:after`);
      },
    });
    delay.use(tracer('inner'));
    delay.use(tracer('outer'));
    const promise = delay(5);
    vi.advanceTimersByTime(5);
    await promise;
    expect(order).toEqual(['outer:before', 'inner:before', 'inner:after', 'outer:after']);
  });

  it('a plugin whose init throws is not left registered', () => {
    const broken: DelayPlugin = {
      name: 'custom',
      version: '1.0.0',
      init() {
        throw new Error('init failed');
      },
    };
    expect(() => delay.use(broken)).toThrow('init failed');
    expect(() => delay.use({ name: 'custom', version: '1.0.0' })).not.toThrow();
  });

  it('a plugin whose destroy throws is still removed', async () => {
    const plugin: DelayPlugin = {
      name: 'broken-destroy',
      version: '1.0.0',
      wrap: () => () => Promise.reject(new Error('should be unwrapped')),
      destroy() {
        throw new Error('destroy failed');
      },
    };
    delay.use(plugin);
    expect(() => delay.unuse('broken-destroy')).toThrow('destroy failed');
    const promise = delay(1);
    vi.advanceTimersByTime(1);
    await expect(promise).resolves.toBeUndefined();
  });

  it('rejects plugins without a name', () => {
    expect(() => delay.use({ version: '1' } as unknown as DelayPlugin)).toThrow(
      expect.objectContaining({ code: DelayErrorCode.INVALID_OPTIONS })
    );
    expect(() => delay.use(null as unknown as DelayPlugin)).toThrow(DelayError);
  });

  it('PluginManager.run() turns a throwing wrapper into a rejection', async () => {
    const manager = new PluginManager();
    manager.register({
      name: 'throws',
      version: '1',
      wrap: () => () => {
        throw new Error('sync');
      },
    });
    await expect(manager.run(10)).rejects.toThrow('sync');
    manager.clear();
    const promise = manager.run(10);
    vi.advanceTimersByTime(10);
    await expect(promise).resolves.toBeUndefined();
  });
});

describe('throttle/debounce typing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('accept functions with typed parameters and keep their signature', () => {
    // 1.0.3 constrained T to (...args: unknown[]) => unknown, which rejects
    // (query: string) => void under strictFunctionTypes (compile error).
    const seen: string[] = [];
    const search = (query: string): void => {
      seen.push(query);
    };
    const debounced = delay.debounce(search, 100);
    const throttled = delay.throttle((id: number, label: string) => `${label}${id * 2}`, 100);

    debounced('a');
    debounced('ab');
    expect(throttled(2, 'x')).toBe('x4');
    vi.advanceTimersByTime(100);
    expect(seen).toEqual(['ab']);
    debounced.cancel();
  });
});
