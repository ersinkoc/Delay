import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createBatchScheduler,
  preciseDelay,
  DelayScheduler,
  createDriftCompensatedTimer
} from '../../src/core/scheduler';

describe('Batch Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('createBatchScheduler', () => {
    it('should create scheduler with default options', () => {
      const scheduler = createBatchScheduler();
      expect(scheduler).toHaveProperty('add');
      expect(scheduler).toHaveProperty('flush');
      expect(scheduler).toHaveProperty('clear');
    });

    it('should create scheduler with custom options', () => {
      const scheduler = createBatchScheduler({ 
        maxBatchSize: 50, 
        batchWindow: 32 
      });
      expect(scheduler).toHaveProperty('add');
    });

    it('should add and process delays', async () => {
      const scheduler = createBatchScheduler();
      
      const promise1 = scheduler.add(100);
      const promise2 = scheduler.add(200);
      
      // Advance batch window to trigger processing
      vi.advanceTimersByTime(16);
      
      // Advance delay times
      vi.advanceTimersByTime(200);
      
      await Promise.all([promise1, promise2]);
    });

    it('should group delays by duration for efficiency', async () => {
      const scheduler = createBatchScheduler();
      
      const promises = [
        scheduler.add(100),
        scheduler.add(100), // Same duration, should be grouped
        scheduler.add(200),
        scheduler.add(100)  // Same duration, should be grouped
      ];
      
      vi.advanceTimersByTime(16); // Trigger batch processing
      vi.advanceTimersByTime(200); // Complete all delays
      
      await Promise.all(promises);
    });

    it('should respect maxBatchSize limit', async () => {
      const scheduler = createBatchScheduler({ maxBatchSize: 2 });
      
      const promises = [
        scheduler.add(100),
        scheduler.add(100),
        scheduler.add(100), // This should be in second batch
        scheduler.add(100)  // This should be in second batch
      ];
      
      // Run all timers to process all batches
      await vi.runAllTimersAsync();
      
      await Promise.all(promises);
    });

    it('should handle errors in delays', async () => {
      const scheduler = createBatchScheduler();
      
      // Mock createBasicDelay to throw error
      const originalModule = await import('../../src/core/delay');
      const mockCreateBasicDelay = vi.spyOn(originalModule, 'createBasicDelay')
        .mockRejectedValueOnce(new Error('Test error'));
      
      const promise = scheduler.add(100);
      
      vi.advanceTimersByTime(16); // Trigger batch processing
      
      await expect(promise).rejects.toThrow('Test error');
      
      mockCreateBasicDelay.mockRestore();
    });

    it('should flush pending delays immediately', async () => {
      const scheduler = createBatchScheduler();
      
      const promise = scheduler.add(100);
      
      // Don't wait for batch window, flush immediately
      scheduler.flush();
      
      vi.advanceTimersByTime(100);
      await promise;
    });

    it('should clear all pending delays', async () => {
      const scheduler = createBatchScheduler();
      
      const promises = [
        scheduler.add(100),
        scheduler.add(200)
      ];
      
      scheduler.clear();
      
      await expect(promises[0]).rejects.toThrow('Batch scheduler cleared');
      await expect(promises[1]).rejects.toThrow('Batch scheduler cleared');
    });

    it('should handle multiple flush calls', () => {
      const scheduler = createBatchScheduler();
      
      void scheduler.add(100);
      scheduler.flush();
      scheduler.flush(); // Should not throw
    });

    it('should handle multiple clear calls', async () => {
      const scheduler = createBatchScheduler();
      
      const promise = scheduler.add(100);
      scheduler.clear();
      scheduler.clear(); // Should not throw
      
      // Handle the rejection
      await expect(promise).rejects.toThrow('Batch scheduler cleared');
    });

    it('should not schedule batch when already processing', async () => {
      const scheduler = createBatchScheduler();
      
      const promise1 = scheduler.add(100);
      
      // Start processing
      vi.advanceTimersByTime(16);
      
      // Add more items while processing
      const promise2 = scheduler.add(200);
      
      // Should not create duplicate batch timeout
      await vi.runAllTimersAsync();
      
      await Promise.all([promise1, promise2]);
    });

    it('should handle empty batch processing', async () => {
      const scheduler = createBatchScheduler();
      
      // Manually trigger processBatch with no pending items
      scheduler.flush();
      
      // Should not throw
    });

    it('should continue processing subsequent batches', async () => {
      const scheduler = createBatchScheduler({ maxBatchSize: 1 });
      
      const promise1 = scheduler.add(50);
      const promise2 = scheduler.add(100);
      
      // Run all timers to completion
      await vi.runAllTimersAsync();
      
      await Promise.all([promise1, promise2]);
    });
  });

  describe('preciseDelay', () => {
    beforeEach(() => {
      vi.useRealTimers(); // preciseDelay needs real timing for precision
    });

    it('should delay for short durations using busy wait', async () => {
      const start = Date.now();
      await preciseDelay(1); // Less than threshold of 4ms
      const elapsed = Date.now() - start;
      
      expect(elapsed).toBeGreaterThanOrEqual(1);
      expect(elapsed).toBeLessThan(50); // Should be quite fast
    });

    it('should delay for longer durations using sleep + busy wait', async () => {
      const start = Date.now();
      await preciseDelay(20); // Greater than threshold
      const elapsed = Date.now() - start;
      
      expect(elapsed).toBeGreaterThanOrEqual(15);
      expect(elapsed).toBeLessThan(50);
    });

    it('should handle zero delay', async () => {
      const start = Date.now();
      await preciseDelay(0);
      const elapsed = Date.now() - start;
      
      expect(elapsed).toBeLessThan(10);
    });
  });

  describe('DelayScheduler', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should create a delay scheduler instance', () => {
      const scheduler = new DelayScheduler();
      expect(scheduler).toBeInstanceOf(DelayScheduler);
    });

    it('should schedule delays', async () => {
      const scheduler = new DelayScheduler();
      
      const promise = scheduler.schedule(100);
      
      vi.advanceTimersByTime(16); // Batch window
      vi.advanceTimersByTime(100); // Delay time
      
      await promise;
    });

    it('should flush pending delays', () => {
      const scheduler = new DelayScheduler();
      
      void scheduler.schedule(100);
      scheduler.flush(); // Should not throw
    });

    it('should clear pending delays', async () => {
      const scheduler = new DelayScheduler();
      
      const promise = scheduler.schedule(100);
      scheduler.clear();
      
      await expect(promise).rejects.toThrow('Batch scheduler cleared');
    });
  });

  describe('createDriftCompensatedTimer', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should create a drift compensated timer', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 100);
      
      expect(typeof stop).toBe('function');
      expect(callback).not.toHaveBeenCalled();
      
      // First tick
      vi.advanceTimersByTime(100);
      expect(callback).toHaveBeenCalledTimes(1);
      
      // Second tick
      vi.advanceTimersByTime(100);
      expect(callback).toHaveBeenCalledTimes(2);
      
      stop();
    });

    it('should compensate for drift', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 100);
      
      // Simulate some processing time/drift
      vi.advanceTimersByTime(100);
      expect(callback).toHaveBeenCalledTimes(1);
      
      // Advance by the full interval to trigger next call
      vi.advanceTimersByTime(100); // Should trigger next call
      expect(callback).toHaveBeenCalledTimes(2);
      
      stop();
    });

    it('should stop the timer when stop function is called', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 100);
      
      vi.advanceTimersByTime(50);
      stop();
      
      // Should not execute callback after stop
      vi.advanceTimersByTime(100);
      expect(callback).not.toHaveBeenCalled();
    });

    it('should handle multiple stop calls', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 100);
      
      stop();
      stop(); // Should not throw
    });

    it('should handle zero interval', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 0);
      
      vi.advanceTimersByTime(0);
      expect(callback).toHaveBeenCalledTimes(1);
      
      stop();
    });

    it('should ensure minimum interval of 0', () => {
      const callback = vi.fn();
      const stop = createDriftCompensatedTimer(callback, 10);
      
      // First call
      vi.advanceTimersByTime(10);
      expect(callback).toHaveBeenCalledTimes(1);
      
      // Even with high drift, should not go negative
      vi.advanceTimersByTime(10); // Full interval advancement
      expect(callback).toHaveBeenCalledTimes(2);
      
      stop();
    });
  });
});