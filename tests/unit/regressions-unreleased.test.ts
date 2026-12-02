import { describe, it, expect, afterEach, vi } from 'vitest';
/**
 * Regression tests for defects reproducible against the published 1.2.0 build.
 */
import delay, { DelayErrorCode, addJitter, createBatchScheduler } from '../../src/index';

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
