import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRepeatDelay } from '../../src/core/repeat';
import { DelayError } from '../../src/types/index';

describe('Repeat Functionality', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('createRepeatDelay', () => {
    it('should execute function immediately and then at intervals', async () => {
      const fn = vi.fn().mockResolvedValue('result');
      
      const controller = createRepeatDelay(fn, 1000);
      
      // Let any async operations complete
      await vi.runOnlyPendingTimersAsync();
      const initialCalls = fn.mock.calls.length;
      
      // Advance time and run all pending timers
      vi.advanceTimersByTime(1000);
      await vi.runOnlyPendingTimersAsync();
      const callsAfterFirst = fn.mock.calls.length;
      expect(callsAfterFirst).toBeGreaterThan(initialCalls);
      
      vi.advanceTimersByTime(1000);
      await vi.runOnlyPendingTimersAsync();
      const callsAfterSecond = fn.mock.calls.length;
      expect(callsAfterSecond).toBeGreaterThan(callsAfterFirst);
      
      controller.stop();
    });

    it('should handle async functions', async () => {
      const fn = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
        return 'async result';
      });
      
      const controller = createRepeatDelay(fn, 1000);
      
      expect(fn).toHaveBeenCalledTimes(1);
      
      vi.advanceTimersByTime(1000);
      await vi.runOnlyPendingTimersAsync();
      expect(fn).toHaveBeenCalledTimes(2);
      
      controller.stop();
    });

    it('should continue execution even if function throws', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fn = vi.fn(() => {
        throw new Error('Function error');
      });
      
      const controller = createRepeatDelay(fn, 1000);
      
      expect(fn).toHaveBeenCalledTimes(1);
      expect(consoleSpy).toHaveBeenCalledWith('Error in repeat function:', expect.any(Error));
      
      // Should continue despite error
      vi.advanceTimersByTime(1000);
      expect(fn).toHaveBeenCalledTimes(2);
      expect(consoleSpy).toHaveBeenCalledTimes(2);
      
      controller.stop();
      consoleSpy.mockRestore();
    });

    it('should stop execution when stop is called', () => {
      const fn = vi.fn();
      
      const controller = createRepeatDelay(fn, 1000);
      expect(fn).toHaveBeenCalledTimes(1);
      
      controller.stop();
      
      vi.advanceTimersByTime(2000);
      expect(fn).toHaveBeenCalledTimes(1); // No additional calls
    });

    it('should pause and resume execution', async () => {
      const fn = vi.fn();
      
      const controller = createRepeatDelay(fn, 1000);
      await vi.runOnlyPendingTimersAsync();
      const initialCalls = fn.mock.calls.length;
      
      controller.pause();
      expect(controller.isPaused()).toBe(true);
      
      vi.advanceTimersByTime(1000);
      await vi.runOnlyPendingTimersAsync();
      expect(fn).toHaveBeenCalledTimes(initialCalls); // Paused, no new calls
      
      controller.resume();
      expect(controller.isPaused()).toBe(false);
      
      vi.advanceTimersByTime(1000);
      await vi.runOnlyPendingTimersAsync();
      expect(fn.mock.calls.length).toBeGreaterThan(initialCalls); // Resumed, new call
      
      controller.stop();
    });

    it('should report correct status', () => {
      const fn = vi.fn();
      
      const controller = createRepeatDelay(fn, 1000);
      
      expect(controller.isPaused()).toBe(false);
      expect(controller.isStopped()).toBe(false);
      
      controller.pause();
      expect(controller.isPaused()).toBe(true);
      expect(controller.isStopped()).toBe(false);
      
      controller.resume();
      expect(controller.isPaused()).toBe(false);
      expect(controller.isStopped()).toBe(false);
      
      controller.stop();
      expect(controller.isPaused()).toBe(false);
      expect(controller.isStopped()).toBe(true);
    });

    it('should validate function parameter', () => {
      expect(() => createRepeatDelay('not a function' as any, 1000)).toThrow(DelayError);
      expect(() => createRepeatDelay(null as any, 1000)).toThrow(DelayError);
      expect(() => createRepeatDelay(undefined as any, 1000)).toThrow(DelayError);
    });

    it('should validate interval parameter', () => {
      const fn = vi.fn();
      
      expect(() => createRepeatDelay(fn, -1000)).toThrow(DelayError);
      expect(() => createRepeatDelay(fn, 'invalid' as any)).toThrow(DelayError);
      expect(() => createRepeatDelay(fn, NaN)).toThrow(DelayError);
    });

    it('should handle zero interval', async () => {
      const fn = vi.fn();
      
      const controller = createRepeatDelay(fn, 0);
      expect(fn).toHaveBeenCalledTimes(1);
      
      vi.advanceTimersByTime(0);
      await vi.runOnlyPendingTimersAsync();
      expect(fn).toHaveBeenCalledTimes(2);
      
      controller.stop();
    });

    it('should not execute after stop even if timer fires', () => {
      const fn = vi.fn();
      
      const controller = createRepeatDelay(fn, 1000);
      expect(fn).toHaveBeenCalledTimes(1);
      
      // Stop immediately
      controller.stop();
      
      // Even if timer somehow fires, function shouldn't be called
      vi.advanceTimersByTime(1000);
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });
});