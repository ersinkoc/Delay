import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { throttle, debounce } from '../../src/utils/throttle-debounce.js';

describe('Throttle and Debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  describe('throttle', () => {
    it('should limit function calls to specified interval', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100);

      throttled();
      throttled();
      throttled();

      expect(fn).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(100);

      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should call function immediately on first call (leading edge)', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { leading: true });

      throttled();
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should not call function immediately when leading is false', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { leading: false });

      throttled();
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should call function on trailing edge when trailing is true', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { trailing: true });

      throttled();
      throttled();

      expect(fn).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should not call function on trailing edge when trailing is false', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { trailing: false });

      throttled();
      throttled();

      expect(fn).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should preserve function arguments', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100);

      throttled('arg1', 'arg2');
      expect(fn).toHaveBeenCalledWith('arg1', 'arg2');
    });

    it('should preserve function context', () => {
      const obj = {
        value: 42,
        method: vi.fn(function (this: any) {
          return this.value;
        }),
      };

      const throttled = throttle(obj.method, 100);
      throttled.call(obj);

      expect(obj.method).toHaveBeenCalled();
    });

    it('should cancel pending calls when cancel is called', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100) as any;

      throttled();
      throttled();
      throttled.cancel();

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should flush pending calls when flush is called', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100) as any;

      throttled();
      throttled();

      expect(fn).toHaveBeenCalledTimes(1);

      throttled.flush();
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should return the result of the function', () => {
      const fn = vi.fn().mockReturnValue('result');
      const throttled = throttle(fn, 100);

      const result = throttled();
      expect(result).toBe('result');
    });
  });

  describe('debounce', () => {
    it('should delay function execution until after delay', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100);

      debounced();
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(99);
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should reset delay on subsequent calls', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100);

      debounced();
      vi.advanceTimersByTime(50);

      debounced();
      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should call function immediately when leading is true', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { leading: true });

      debounced();
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should not call function on trailing edge when trailing is false', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { trailing: false });

      debounced();
      vi.advanceTimersByTime(100);

      expect(fn).toHaveBeenCalledTimes(0);
    });

    it('should respect maxWait option', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { maxWait: 150 });

      debounced();

      vi.advanceTimersByTime(50);
      debounced();

      vi.advanceTimersByTime(50);
      debounced();

      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should preserve function arguments from last call', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100);

      debounced('first');
      debounced('second');
      debounced('third');

      vi.advanceTimersByTime(100);

      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith('third');
    });

    it('should preserve function context', () => {
      const obj = {
        value: 42,
        method: vi.fn(function (this: any) {
          return this.value;
        }),
      };

      const debounced = debounce(obj.method, 100);
      debounced.call(obj);

      vi.advanceTimersByTime(100);
      expect(obj.method).toHaveBeenCalled();
    });

    it('should cancel pending calls when cancel is called', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100);

      debounced();
      debounced.cancel();

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(0);
    });

    it('should flush pending calls when flush is called', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100);

      debounced();
      debounced.flush();

      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should return the result of the function when flushed', () => {
      const fn = vi.fn().mockReturnValue('result');
      const debounced = debounce(fn, 100);

      debounced();
      const result = debounced.flush();

      expect(result).toBe('result');
    });

    it('should handle both leading and trailing calls', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { leading: true, trailing: true });

      debounced();
      expect(fn).toHaveBeenCalledTimes(1);

      // Call again to ensure trailing will trigger
      debounced();

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should handle multiple maxWait triggers', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { maxWait: 50 });

      debounced();

      vi.advanceTimersByTime(25);
      debounced();

      vi.advanceTimersByTime(25);
      expect(fn).toHaveBeenCalledTimes(0); // No call yet since wait=100ms hasn't passed

      debounced();
      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(1); // Now it should trigger
    });
  });

  describe('Edge cases', () => {
    it('should handle zero delay for throttle', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 0);

      throttled();
      expect(fn).toHaveBeenCalledTimes(1);

      // With zero delay, second call should execute immediately
      throttled();
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should handle zero delay for debounce', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 0);

      debounced();
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(0);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should handle function that throws in throttle', () => {
      const fn = vi.fn().mockImplementation(() => {
        throw new Error('Function error');
      });
      const throttled = throttle(fn, 100);

      expect(() => throttled()).toThrow('Function error');
    });

    it('should handle function that throws in debounce', () => {
      const fn = vi.fn().mockImplementation(() => {
        throw new Error('Function error');
      });
      const debounced = debounce(fn, 100);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      debounced();

      // Run by the timer, where nobody can catch it: printed, not thrown
      expect(() => {
        vi.advanceTimersByTime(100);
      }).not.toThrow();
      expect(error).toHaveBeenCalledWith(
        '[@oxog/delay] throttled/debounced function failed:',
        expect.objectContaining({ message: 'Function error' })
      );
      error.mockRestore();
    });

    it('should clean up timers properly on cancel', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100) as any;
      const debounced = debounce(fn, 100) as any;

      throttled();
      debounced();

      throttled.cancel();
      debounced.cancel();

      // Should not throw or cause memory leaks
      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1); // Only from throttle's leading call
    });

    // Additional coverage for throttle edge cases
    it('should handle throttle with negative time since last call', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100);

      // Mock Date.now to simulate negative time difference
      const originalNow = Date.now;
      let timeValue = 1000;
      Date.now = vi.fn(() => timeValue);

      throttled();
      expect(fn).toHaveBeenCalledTimes(1);

      // Simulate going backwards in time
      timeValue = 500;
      throttled();
      expect(fn).toHaveBeenCalledTimes(2); // Should invoke due to negative time

      Date.now = originalNow;
    });

    it('should handle throttle timer expired edge case', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100);

      throttled();
      expect(fn).toHaveBeenCalledTimes(1);

      // Call again to trigger remainingWait calculation
      vi.advanceTimersByTime(50);
      throttled();

      // Should reschedule timer with remaining time
      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should handle throttle with trailing disabled and multiple calls', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { trailing: false });

      throttled();
      expect(fn).toHaveBeenCalledTimes(1);

      throttled();
      throttled();

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1); // No trailing call
    });

    it('should handle throttle flush with no pending timer', () => {
      const fn = vi.fn().mockReturnValue('result');
      const throttled = throttle(fn, 100) as any;

      // Flush without any pending calls
      const result = throttled.flush();
      expect(result).toBeUndefined(); // Returns cached result
    });

    it('should handle debounce with maxWait and leading=true', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 200, { maxWait: 100, leading: true });

      debounced();
      expect(fn).toHaveBeenCalledTimes(1); // Leading call

      vi.advanceTimersByTime(50);
      debounced();

      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(1); // maxWait not triggered yet

      vi.advanceTimersByTime(100); // Complete the wait
      expect(fn).toHaveBeenCalledTimes(2); // Now trailing edge should fire
    });

    it('should handle debounce cancel with maxWait timer', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 200, { maxWait: 100 });

      debounced();
      vi.advanceTimersByTime(50);
      debounced();

      debounced.cancel(); // Should cancel both regular and maxWait timers

      vi.advanceTimersByTime(150);
      expect(fn).toHaveBeenCalledTimes(0);
    });

    it('should handle debounce flush with no pending timer', () => {
      const fn = vi.fn().mockReturnValue('result');
      const debounced = debounce(fn, 100);

      // Flush without any pending calls
      const result = debounced.flush();
      expect(result).toBeUndefined(); // Returns cached result
    });

    it('should handle debounce trailing edge with no args', () => {
      const fn = vi.fn();
      const debounced = debounce(fn, 100, { trailing: true });

      debounced();

      // Manually trigger trailingEdge scenario where lastArgs is undefined
      debounced.cancel(); // This clears lastArgs

      // Create a new timer without args
      vi.advanceTimersByTime(100);

      // Should handle gracefully
    });

    it('should handle throttle with both leading and trailing false', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100, { leading: false, trailing: false });

      throttled();
      expect(fn).toHaveBeenCalledTimes(0);

      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(0); // No execution at all
    });

    it('should handle complex throttle scenarios with remainingWait', () => {
      const fn = vi.fn();
      const throttled = throttle(fn, 100);

      throttled(); // First call
      expect(fn).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(50); // 50ms later
      throttled(); // Should schedule for remaining 50ms

      vi.advanceTimersByTime(50); // Complete the wait
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });
  describe('no timer left behind', () => {
    it('throttle: cancel() clears a late timer replaced by a new call', () => {
      vi.setSystemTime(1000);
      const throttled = throttle(() => {}, 100) as any;
      throttled();
      vi.setSystemTime(1150); // the window's timer is late and still pending
      throttled();
      throttled.cancel();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('throttle: flush() clears the pending timer', () => {
      const throttled = throttle(() => {}, 100) as any;
      throttled();
      throttled();
      throttled.flush();
      throttled.cancel();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('debounce: cancel() clears the timers replaced each time maxWait is crossed', () => {
      vi.setSystemTime(1000);
      const debounced = debounce(() => {}, 100, { maxWait: 200 });
      debounced();
      vi.setSystemTime(1250); // maxWait crossed while the timer is still pending
      debounced();
      vi.setSystemTime(1500);
      debounced();
      debounced.cancel();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('debounce: flush() clears the pending timer', () => {
      const debounced = debounce(() => {}, 100);
      debounced();
      debounced.flush();
      debounced.cancel();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
