import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getError } from '../helpers/get-error';
import { createBasicDelay } from '../../src/core/delay.js';
import delay from '../../src/index';
import { promiseState } from '../helpers/promise-state';
import { DelayError, DelayErrorCode } from '../../src/types/index.js';

describe('Core Delay Functionality', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  describe('createBasicDelay', () => {
    it('should resolve after specified milliseconds', async () => {
      const promise = createBasicDelay(1000);
      
      vi.advanceTimersByTime(999);
      expect(await promiseState(promise)).toBe('pending');
      
      vi.advanceTimersByTime(1);
      await expect(promise).resolves.toBeUndefined();
    });

    it('should resolve immediately for zero delay', async () => {
      const promise = createBasicDelay(0);
      
      // Allow any immediate promises to resolve
      await vi.runOnlyPendingTimersAsync();
      
      await expect(promise).resolves.toBeUndefined();
    });

    it('should reject with DelayError for negative delay', async () => {
      await expect(createBasicDelay(-100)).rejects.toThrow(DelayError);
      await expect(createBasicDelay(-100)).rejects.toThrow('cannot be negative');
    });

    it('should reject with DelayError for non-finite delay', async () => {
      await expect(createBasicDelay(Infinity)).rejects.toThrow(DelayError);
      await expect(createBasicDelay(NaN)).rejects.toThrow(DelayError);
    });

    it('should reject with DelayError for non-number delay', async () => {
      await expect(createBasicDelay('100' as any)).rejects.toThrow(DelayError);
      await expect(createBasicDelay(null as any)).rejects.toThrow(DelayError);
    });

    it('should handle AbortSignal cancellation', async () => {
      const controller = new AbortController();
      const promise = createBasicDelay(1000, { signal: controller.signal });
      
      vi.advanceTimersByTime(500);
      controller.abort();
      
      await expect(promise).rejects.toThrow(DelayError);
      await expect(promise).rejects.toThrow('cancelled');
    });

    it('should reject immediately if signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      
      const promise = createBasicDelay(1000, { signal: controller.signal });
      await expect(promise).rejects.toThrow(DelayError);
    });

    it('should call progress callback during delay', async () => {
      const onProgress = vi.fn();
      const promise = createBasicDelay(1000, { 
        onProgress, 
        progressInterval: 100 
      });
      
      // Initial call happens immediately
      expect(onProgress).toHaveBeenCalledTimes(1);
      expect(onProgress).toHaveBeenCalledWith(expect.any(Number), 1000);
      
      vi.advanceTimersByTime(100);
      expect(onProgress).toHaveBeenCalledTimes(2);
      
      vi.advanceTimersByTime(300);
      expect(onProgress).toHaveBeenCalledTimes(5); // Initial + 100 + 200 + 300 + 400
      
      vi.advanceTimersByTime(600);
      await promise;
      
      // Should have been called for: initial, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000
      expect(onProgress).toHaveBeenCalledTimes(11);
    });

    it('should not call progress callback for short delays', async () => {
      const onProgress = vi.fn();
      const promise = createBasicDelay(50, { 
        onProgress, 
        progressInterval: 100 
      });
      
      vi.advanceTimersByTime(50);
      await promise;
      
      expect(onProgress).not.toHaveBeenCalled();
    });
  });

  describe('Time unit helpers', () => {
    it('should convert seconds to milliseconds', async () => {
      const promise = delay.seconds(2);
      
      vi.advanceTimersByTime(1999);
      expect(await promiseState(promise)).toBe('pending');
      
      vi.advanceTimersByTime(1);
      await expect(promise).resolves.toBeUndefined();
    });

    it('should handle fractional seconds', async () => {
      const promise = delay.seconds(1.5);
      
      vi.advanceTimersByTime(1499);
      expect(await promiseState(promise)).toBe('pending');
      
      vi.advanceTimersByTime(1);
      await expect(promise).resolves.toBeUndefined();
    });

    it('should pass options to underlying delay', async () => {
      const controller = new AbortController();
      const promise = delay.seconds(1, { signal: controller.signal });
      
      vi.advanceTimersByTime(500);
      controller.abort();
      
      await expect(promise).rejects.toThrow(DelayError);
    });
  });

  describe('Error handling', () => {
    it('should create DelayError with correct code', async () => {
      const error = await getError(() => createBasicDelay(-100));
      expect(error).toBeInstanceOf(DelayError);
      expect((error as DelayError).code).toBe(DelayErrorCode.NEGATIVE_DELAY);
      expect((error as DelayError).details).toEqual({ value: -100 });
    });

    it('should preserve error prototype chain', async () => {
      const error = await getError(() => createBasicDelay(-100));
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(DelayError);
      expect((error as DelayError).name).toBe('DelayError');
    });
  });
});
