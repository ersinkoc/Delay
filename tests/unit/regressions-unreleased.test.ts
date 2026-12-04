import { describe, it, expect, afterEach, vi } from 'vitest';
/**
 * Regression tests for defects reproducible against the published 1.2.0 build
 * (and, for the throttle/debounce wait and until/while predicate tests, 1.3.2).
 */
import delay, {
  DelayError,
  DelayErrorCode,
  addJitter,
  createBatchScheduler,
  debounce,
  retryDelay,
  throttle,
} from '../../src/index';
import { promiseState } from '../helpers/promise-state';

describe('batch scheduler: delays beyond maxBatchSize', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('start one window later instead of waiting for the previous batch to finish', async () => {
    vi.useFakeTimers();
    const scheduler = createBatchScheduler({ maxBatchSize: 1, batchWindow: 16 });
    const resolvedAt: Record<string, number> = {};
    const start = Date.now();
    void scheduler.add(1000).then(() => {
      resolvedAt['long'] = Date.now() - start;
    });
    void scheduler.add(10).then(() => {
      resolvedAt['short'] = Date.now() - start;
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(resolvedAt).toEqual({ short: 42 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(resolvedAt).toEqual({ short: 42, long: 1016 });
  });

  it('clear() rejects queued delays but lets started ones finish', async () => {
    vi.useFakeTimers();
    const scheduler = createBatchScheduler({ maxBatchSize: 1 });
    const started = scheduler.add(10);
    const queued = scheduler.add(10);
    await vi.advanceTimersByTimeAsync(16);
    scheduler.clear();
    await expect(queued).rejects.toThrow('Batch scheduler cleared');
    await vi.advanceTimersByTimeAsync(20);
    await expect(started).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('delay.random() validates the base duration', () => {
  it('rejects a negative base like delay() instead of resolving immediately', async () => {
    await expect(delay.random(-5000)).rejects.toMatchObject({
      code: DelayErrorCode.NEGATIVE_DELAY,
    });
    await expect(delay.random(Number.NaN)).rejects.toMatchObject({
      code: DelayErrorCode.INVALID_TIME,
    });
    expect(() => addJitter(-100, 0.1)).toThrow(/negative/);
    expect(addJitter(0, 1)).toBe(0);
  });
});

describe('batch scheduler options', () => {
  it('reject an invalid maxBatchSize or batchWindow', () => {
    for (const maxBatchSize of [0, 1.5, Number.NaN]) {
      expect(() => createBatchScheduler({ maxBatchSize })).toThrow(
        expect.objectContaining({ code: DelayErrorCode.INVALID_OPTIONS })
      );
    }
    for (const batchWindow of [-1, Number.NaN, Infinity]) {
      expect(() => createBatchScheduler({ batchWindow })).toThrow(
        expect.objectContaining({ code: DelayErrorCode.INVALID_OPTIONS })
      );
    }
    expect(() => createBatchScheduler({ maxBatchSize: 1, batchWindow: 0 })).not.toThrow();
  });
});

describe('retry with an AbortSignal', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not call fn when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fn = vi.fn();
    await expect(
      retryDelay(fn, { attempts: 3, delay: 10, signal: controller.signal })
    ).rejects.toMatchObject({ code: DelayErrorCode.CANCELLED });
    expect(fn).not.toHaveBeenCalled();
  });

  it('stops during the wait between attempts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fn = vi.fn(() => {
      throw new Error('fail');
    });
    const result = retryDelay(fn, { attempts: 5, delay: 1000, signal: controller.signal }).catch(
      (error: { code?: string }) => error.code
    );
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    expect(await result).toBe(DelayErrorCode.CANCELLED);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects at once when aborted during an attempt', async () => {
    const controller = new AbortController();
    let release!: (value: string) => void;
    const attempt = new Promise<string>((resolve) => {
      release = resolve;
    });
    const result = retryDelay(() => attempt, {
      attempts: 3,
      delay: 10,
      signal: controller.signal,
    }).catch((error: { code?: string }) => error.code);
    controller.abort();
    expect(await result).toBe(DelayErrorCode.CANCELLED);
    release('late');
  });
});

describe('retry delay function results', () => {
  it('reject NaN, negative and non-finite values with a retry error', async () => {
    const fail = (): never => {
      throw new Error('boom');
    };
    await expect(retryDelay(fail, { attempts: 3, delay: () => Number.NaN })).rejects.toMatchObject({
      code: DelayErrorCode.INVALID_TIME,
      message: expect.stringContaining('Retry delay function returned an invalid delay'),
    });
    await expect(retryDelay(fail, { attempts: 3, delay: () => -5 })).rejects.toMatchObject({
      code: DelayErrorCode.NEGATIVE_DELAY,
      message: expect.stringContaining('Retry delay function returned a negative delay'),
    });
    await expect(retryDelay(fail, { attempts: 3, delay: () => Infinity })).rejects.toMatchObject({
      message: expect.stringContaining('Retry delay function'),
    });
  });
});

describe('throttle/debounce wait validation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a non-finite wait instead of polling forever; a negative wait means 0', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    for (const wrap of [throttle, debounce, delay.throttle, delay.debounce]) {
      for (const ms of [NaN, Infinity, undefined]) {
        expect(() => wrap(fn, ms as number)).toThrow(
          expect.objectContaining({ code: DelayErrorCode.INVALID_TIME })
        );
      }
    }
    expect(vi.getTimerCount()).toBe(0);

    const negative = debounce(fn, -1);
    negative();
    vi.advanceTimersByTime(0);
    expect(fn).toHaveBeenCalledTimes(1);
    fn.mockClear();

    const debounced = debounce(fn, 0);
    debounced();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('delay.until()/delay.while() with a promise-returning predicate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects with INVALID_OPTIONS instead of resolving at once or polling forever', async () => {
    vi.useFakeTimers();
    const asyncFalse = (async () => false) as unknown as () => boolean;
    const asyncTrue = (async () => true) as unknown as () => boolean;
    const until = delay.until(asyncFalse);
    const whilst = delay.while(asyncTrue);
    until.catch(() => {});
    whilst.catch(() => {});
    await vi.advanceTimersByTimeAsync(200);

    expect(await promiseState(until)).toBe('rejected');
    expect(await promiseState(whilst)).toBe('rejected');
    for (const p of [until, whilst]) {
      const error = await p.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DelayError);
      expect((error as DelayError).code).toBe(DelayErrorCode.INVALID_OPTIONS);
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('delay.idle(): timeout above the timer range', () => {
  const g = globalThis as Record<string, unknown>;

  afterEach(() => {
    delete g['requestIdleCallback'];
    delete g['cancelIdleCallback'];
    vi.useRealTimers();
  });

  /** requestIdleCallback that runs the callback after `idleAfter` ms (never when null) */
  async function idleOutcome(
    timeout: number,
    idleAfter: number | null,
    wait: number
  ): Promise<string> {
    vi.useFakeTimers();
    g['requestIdleCallback'] = (cb: (d: IdleDeadline) => void): unknown =>
      idleAfter === null
        ? undefined
        : setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 10 }), idleAfter);
    g['cancelIdleCallback'] = (id: ReturnType<typeof setTimeout>): void => clearTimeout(id);
    let result = 'pending';
    delay.idle({ timeout }).then(
      () => (result = 'resolved'),
      (e: unknown) => (result = `rejected ${(e as DelayError).code}`)
    );
    await vi.advanceTimersByTimeAsync(wait);
    return result;
  }

  it('does not reject at once for a timeout above 2^31 - 1 ms', async () => {
    expect(await idleOutcome(30 * 24 * 3600 * 1000, 50, 100)).toBe('resolved');
  });

  it('still times out after a long finite timeout, and after a short one', async () => {
    const long = 2147483647 + 1000;
    expect(await idleOutcome(long, null, long + 1)).toBe(`rejected ${DelayErrorCode.TIMEOUT}`);
    expect(await idleOutcome(1000, null, 1001)).toBe(`rejected ${DelayErrorCode.TIMEOUT}`);
  });
});

describe('async callbacks that reject are not unhandled rejections', () => {
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

  async function collectUnhandled(run: () => Promise<void>): Promise<unknown[]> {
    const unhandled: unknown[] = [];
    const probe = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', probe);
    try {
      await run();
      await settle();
    } finally {
      process.off('unhandledRejection', probe);
    }
    return unhandled;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retry() logs a rejecting async onRetry like a throwing one', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let calls = 0;
    const unhandled = await collectUnhandled(async () => {
      const result = await retryDelay(
        () => {
          calls++;
          if (calls === 1) throw new Error('first attempt');
          return 'done';
        },
        {
          attempts: 2,
          delay: 0,
          // eslint-disable-next-line @typescript-eslint/no-misused-promises -- an async callback is the case under test
          onRetry: async () => {
            throw new Error('report failed');
          },
        }
      );
      expect(result).toBe('done');
    });
    expect(unhandled).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith(
      'Error in retry callback:',
      expect.objectContaining({ message: 'report failed' })
    );
  });

  it('repeat() logs a rejecting async onError like a throwing one', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unhandled = await collectUnhandled(async () => {
      let ran!: () => void;
      const first = new Promise<void>((resolve) => (ran = resolve));
      const controller = delay.repeat(
        () => {
          ran();
          throw new Error('tick failed');
        },
        0,
        {
          stopOnError: true,
          // eslint-disable-next-line @typescript-eslint/no-misused-promises -- an async callback is the case under test
          onError: async () => {
            throw new Error('handler failed');
          },
        }
      );
      await first;
      await settle();
      controller.stop();
    });
    expect(unhandled).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith(
      'Error in repeat error handler:',
      expect.objectContaining({ message: 'handler failed' })
    );
  });

  it('until() / while() with a rejecting async predicate reject with INVALID_OPTIONS only', async () => {
    const unhandled = await collectUnhandled(async () => {
      const predicate = (async () => {
        throw new Error('predicate failed');
      }) as unknown as () => boolean;
      await expect(delay.until(predicate)).rejects.toMatchObject({
        code: DelayErrorCode.INVALID_OPTIONS,
      });
      await expect(delay.while(predicate)).rejects.toMatchObject({
        code: DelayErrorCode.INVALID_OPTIONS,
      });
    });
    expect(unhandled).toEqual([]);
  });
});

describe('throttle/debounce: a failing call run by the timer is printed', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a sync throw does not escape from the timer', () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const debounced = debounce(() => {
      throw new Error('trailing failed');
    }, 10);
    const throttled = throttle(
      () => {
        throw new Error('trailing failed');
      },
      10,
      { leading: false }
    );

    debounced();
    throttled();
    expect(() => vi.advanceTimersByTime(20)).not.toThrow();

    expect(error).toHaveBeenCalledTimes(2);
    expect((error.mock.calls[0]?.[1] as Error).message).toBe('trailing failed');
  });

  it('a rejecting async call gets a rejection handler', async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const debounced = debounce(() => Promise.reject(new Error('async failed')), 10);

    void debounced();
    vi.advanceTimersByTime(20);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(error).toHaveBeenCalledTimes(1);
    expect((error.mock.calls[0]?.[1] as Error).message).toBe('async failed');
  });

  it('flush() still throws to its caller', () => {
    const debounced = debounce(() => {
      throw new Error('flushed');
    }, 1000);
    debounced();
    expect(() => debounced.flush()).toThrow('flushed');
  });
});
