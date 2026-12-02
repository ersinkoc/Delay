import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getError } from '../helpers/get-error';
import {
  raceWithTimeout,
  createTimeoutPromise,
  minimumDelay
} from '../../src/utils/promise';
import { DelayError, DelayErrorCode } from '../../src/types/index';

describe('Promise Utilities', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('raceWithTimeout', () => {
    it('should resolve with first promise if it completes before timeout', async () => {
      const fastPromise = Promise.resolve('fast result');
      const slowPromise = new Promise(resolve => setTimeout(() => resolve('slow'), 1000));
      
      const result = raceWithTimeout([fastPromise, slowPromise], 500);
      
      await expect(result).resolves.toBe('fast result');
    });

    it('should timeout if no promise completes in time', async () => {
      const slowPromise = new Promise(resolve => setTimeout(() => resolve('slow'), 1000));
      
      const resultPromise = raceWithTimeout([slowPromise], 500);
      
      vi.advanceTimersByTime(500);
      
      await expect(resultPromise).rejects.toThrow('Operation timed out after 500ms');
      await expect(resultPromise).rejects.toBeInstanceOf(DelayError);
    });

    it('should use custom timeout error', async () => {
      const slowPromise = new Promise(resolve => setTimeout(() => resolve('slow'), 1000));
      const customError = new Error('Custom timeout error');
      
      const resultPromise = raceWithTimeout([slowPromise], 500, customError);
      
      vi.advanceTimersByTime(500);
      
      await expect(resultPromise).rejects.toBe(customError);
    });

    it('should propagate rejection from promises', async () => {
      const rejectingPromise = Promise.reject(new Error('Promise error'));
      
      const resultPromise = raceWithTimeout([rejectingPromise], 500);
      
      await expect(resultPromise).rejects.toThrow('Promise error');
    });
  });

  describe('createTimeoutPromise', () => {
    it('should reject after specified timeout', async () => {
      const timeoutPromise = createTimeoutPromise<string>(500);
      
      vi.advanceTimersByTime(500);
      
      await expect(timeoutPromise).rejects.toThrow('Operation timed out after 500ms');
      await expect(timeoutPromise).rejects.toBeInstanceOf(DelayError);
    });

    it('should use custom error', async () => {
      const customError = new Error('Custom error');
      const timeoutPromise = createTimeoutPromise<string>(500, customError);
      
      vi.advanceTimersByTime(500);
      
      await expect(timeoutPromise).rejects.toBe(customError);
    });

    it('should include timeout details in default error', async () => {
      const timeoutPromise = createTimeoutPromise<string>(1000);
      
      vi.advanceTimersByTime(1000);
      
      const error = await getError(() => timeoutPromise);
      expect(error).toBeInstanceOf(DelayError);
      expect((error as DelayError).details).toEqual({ timeout: 1000 });
      expect((error as DelayError).code).toBe(DelayErrorCode.TIMEOUT);
    });
  });

  describe('minimumDelay', () => {
    it('should wait for minimum delay even if promise resolves faster', async () => {
      const fastPromise = Promise.resolve('result');
      
      const resultPromise = minimumDelay(fastPromise, 1000);
      
      vi.advanceTimersByTime(500);
      // Should not resolve yet
      
      vi.advanceTimersByTime(500);
      const result = await resultPromise;
      
      expect(result).toBe('result');
    });

    it('should return immediately if promise takes longer than minimum', async () => {
      const slowPromise = new Promise(resolve => 
        setTimeout(() => resolve('result'), 1000)
      );
      
      const resultPromise = minimumDelay(slowPromise, 500);
      
      vi.advanceTimersByTime(1000);
      const result = await resultPromise;
      
      expect(result).toBe('result');
    });

    it('should propagate promise rejection', async () => {
      const rejectingPromise = Promise.reject(new Error('Promise error'));
      
      const resultPromise = minimumDelay(rejectingPromise, 1000);
      
      await expect(resultPromise).rejects.toThrow('Promise error');
    });
  });
});