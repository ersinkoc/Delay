import { type DelayOptions, DelayError, DelayErrorCode } from '../types/index.js';
import { validateDelay } from '../utils/validation.js';
import { getHighResolutionTime } from '../utils/time.js';
import {
  MAX_TIMEOUT_MS,
  type TimerHandle,
  type TimerId,
  createCancelledError,
  setLongTimeout,
  unrefTimer,
} from '../utils/timer.js';

export function createBasicDelay(ms: number, options: DelayOptions = {}): Promise<void> {
  const { signal, onProgress, progressInterval = 100, unref = false } = options;

  try {
    validateDelay(ms);
    if (
      onProgress !== undefined &&
      (typeof progressInterval !== 'number' ||
        !Number.isFinite(progressInterval) ||
        progressInterval <= 0)
    ) {
      throw new DelayError(
        `progressInterval must be a positive finite number, got ${String(progressInterval)}`,
        DelayErrorCode.INVALID_OPTIONS,
        { progressInterval }
      );
    }
  } catch (error) {
    return Promise.reject(error);
  }

  return new Promise<void>((resolve, reject) => {
    // Check if already aborted
    if (signal?.aborted) {
      reject(createCancelledError(signal));
      return;
    }

    const startTime = getHighResolutionTime();
    let timer: TimerHandle | undefined;
    let progressIntervalId: TimerId | undefined;
    let isSettled = false;

    const settle = (error?: { value: unknown }): void => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      timer?.clear();
      if (progressIntervalId !== undefined) {
        clearInterval(progressIntervalId);
        progressIntervalId = undefined;
      }
      signal?.removeEventListener('abort', handleAbort);

      if (error) {
        reject(error.value);
      } else {
        resolve();
      }
    };

    function handleAbort(): void {
      settle({ value: createCancelledError(signal) });
    }

    signal?.addEventListener('abort', handleAbort, { once: true });

    // Set up progress tracking
    if (onProgress && ms > progressInterval) {
      const updateProgress = (): void => {
        if (isSettled) {
          return;
        }
        const elapsed = getHighResolutionTime() - startTime;
        try {
          onProgress(Math.min(elapsed, ms), ms);
        } catch (error) {
          // A throwing progress callback fails the delay instead of escaping
          // from a timer callback (uncaught exception) or leaking the interval.
          settle({ value: error });
        }
      };

      progressIntervalId = setInterval(updateProgress, Math.min(progressInterval, MAX_TIMEOUT_MS));
      if (unref) {
        unrefTimer(progressIntervalId);
      }

      // Call immediately for initial progress
      updateProgress();
      if (isSettled) {
        return;
      }
    }

    // Set the main timeout (chained for delays above the 32-bit setTimeout limit)
    timer = setLongTimeout(() => settle(), ms, unref);
  });
}
