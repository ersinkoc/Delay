import { type RetryOptions, DelayError, DelayErrorCode } from '../types/index.js';
import { validateRetryOptions, validateFunction } from '../utils/validation.js';
import { calculateBackoffDelay } from '../utils/random.js';
import { createBasicDelay } from './delay.js';
import { createCancelledError } from '../utils/timer.js';

/**
 * Runs one attempt. With a signal, the attempt rejects with the cancellation
 * error as soon as the signal aborts (the attempt's own result is ignored).
 */
function runAttempt<T>(fn: () => T | Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  let pending: Promise<T>;
  try {
    pending = Promise.resolve(fn());
  } catch (error) {
    pending = Promise.reject(error);
  }
  if (!signal) {
    return pending;
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(createCancelledError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

/** The value a `delay` function returned, checked like `delay(ms)` checks `ms`. */
function checkDelayResult(delayMs: unknown, attempt: number, lastError: Error): number {
  if (typeof delayMs !== 'number' || !Number.isFinite(delayMs)) {
    throw new DelayError(
      `Retry delay function returned an invalid delay for attempt ${attempt}: ${String(delayMs)} (expected a finite number of milliseconds)`,
      DelayErrorCode.INVALID_TIME,
      { attempt, delay: delayMs, lastError: lastError.message, originalError: lastError }
    );
  }
  if (delayMs < 0) {
    throw new DelayError(
      `Retry delay function returned a negative delay for attempt ${attempt}: ${delayMs}`,
      DelayErrorCode.NEGATIVE_DELAY,
      { attempt, delay: delayMs, lastError: lastError.message, originalError: lastError }
    );
  }
  return delayMs;
}

export async function retryDelay<T>(fn: () => T | Promise<T>, options: RetryOptions): Promise<T> {
  validateFunction(fn, 'retry function');
  validateRetryOptions(options);

  const {
    attempts,
    delay,
    backoff = 'linear',
    backoffFactor = 2,
    maxDelay = Infinity,
    onRetry,
    retryIf,
    signal,
  } = options;

  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (signal?.aborted) {
      throw createCancelledError(signal);
    }

    try {
      const result = await runAttempt(fn, signal);
      return result;
    } catch (error) {
      // Aborted while the attempt ran: stop instead of retrying
      if (signal?.aborted) {
        throw createCancelledError(signal);
      }

      lastError = error instanceof Error ? error : new Error(String(error));

      // Check if we should retry this error
      if (retryIf && !retryIf(lastError)) {
        throw lastError;
      }

      // If this was the last attempt, throw the error
      if (attempt === attempts) {
        throw new DelayError(
          `Retry exhausted after ${attempts} attempts: ${lastError.message}`,
          DelayErrorCode.RETRY_EXHAUSTED,
          {
            attempts,
            lastError: lastError.message,
            originalError: lastError,
          }
        );
      }

      // Call the retry callback if provided
      if (onRetry) {
        const logCallbackError = (callbackError: unknown): void => {
          // Don't let callback errors break the retry logic
          console.error('Error in retry callback:', callbackError);
        };
        try {
          const result: unknown = onRetry(lastError, attempt);
          // An async callback that rejects is logged like one that throws
          if (result instanceof Promise) result.catch(logCallbackError);
        } catch (callbackError) {
          logCallbackError(callbackError);
        }
      }

      // Calculate delay for next attempt
      let delayMs: number;
      if (typeof delay === 'function') {
        delayMs = checkDelayResult(delay(attempt), attempt, lastError);
      } else {
        delayMs = calculateBackoffDelay(delay, attempt, backoff, backoffFactor, maxDelay);
      }

      // Wait before next attempt
      if (delayMs > 0) {
        await createBasicDelay(delayMs, { signal });
      }
    }
  }

  // This should never be reached due to validation (attempts >= 1), but provide fallback
  throw (
    lastError ||
    new DelayError('Retry failed with unknown error', DelayErrorCode.RETRY_EXHAUSTED, { attempts })
  );
}

export function createRetryWithDefaults(defaultOptions: Partial<RetryOptions>) {
  return function <T>(fn: () => T | Promise<T>, options?: Partial<RetryOptions>): Promise<T> {
    const mergedOptions = { ...defaultOptions, ...options } as RetryOptions;
    return retryDelay(fn, mergedOptions);
  };
}

export function retryWithExponentialBackoff<T>(
  fn: () => T | Promise<T>,
  attempts = 3,
  baseDelay = 1000,
  maxDelay = 30000
): Promise<T> {
  return retryDelay(fn, {
    attempts,
    delay: baseDelay,
    backoff: 'exponential',
    maxDelay,
  });
}

export function retryWithLinearBackoff<T>(
  fn: () => T | Promise<T>,
  attempts = 3,
  baseDelay = 1000,
  maxDelay = 10000
): Promise<T> {
  return retryDelay(fn, {
    attempts,
    delay: baseDelay,
    backoff: 'linear',
    maxDelay,
  });
}
