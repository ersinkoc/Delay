import { DelayError, DelayErrorCode, type TimeoutOptions } from '../types/index.js';
import { createBasicDelay } from '../core/delay.js';
import { validateDelay } from './validation.js';
import { type TimerHandle, createCancelledError, setLongTimeout } from './timer.js';

export async function raceWithTimeout<T>(
  promises: Promise<T>[],
  timeoutMs: number,
  timeoutError?: Error
): Promise<T> {
  validateDelay(timeoutMs);

  let timer: TimerHandle | undefined;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setLongTimeout(() => {
      reject(
        timeoutError ||
          new DelayError(`Operation timed out after ${timeoutMs}ms`, DelayErrorCode.TIMEOUT, {
            timeout: timeoutMs,
          })
      );
    }, timeoutMs);
  });

  try {
    // Promise.race subscribes to every input, so a promise that rejects after
    // the timeout won is still handled (no unhandled rejection).
    return await Promise.race([...promises, timeoutPromise]);
  } finally {
    timer?.clear();
  }
}

export function createTimeoutPromise<T>(
  ms: number,
  error?: Error,
  options: TimeoutOptions = {}
): Promise<T> {
  const { signal, unref = false } = options;

  return new Promise<T>((_, reject) => {
    validateDelay(ms);

    if (signal?.aborted) {
      reject(createCancelledError(signal));
      return;
    }

    const onAbort = (): void => {
      timer.clear();
      reject(createCancelledError(signal));
    };

    const timer = setLongTimeout(
      () => {
        signal?.removeEventListener('abort', onAbort);
        reject(
          error ||
            new DelayError(`Operation timed out after ${ms}ms`, DelayErrorCode.TIMEOUT, {
              timeout: ms,
            })
        );
      },
      ms,
      unref
    );

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function minimumDelay<T>(promise: Promise<T>, minMs: number): Promise<T> {
  const [result] = await Promise.all([promise, createBasicDelay(minMs)]);
  return result;
}
