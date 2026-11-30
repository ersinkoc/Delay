import { DelayError, DelayErrorCode } from '../types/index.js';

/**
 * Largest delay `setTimeout` accepts. Larger values (or anything that does not
 * fit in a signed 32-bit integer) make Node.js and browsers fire the timer
 * after ~1ms instead, so longer waits are split into chained chunks.
 */
export const MAX_TIMEOUT_MS = 2147483647;

export type TimerId = ReturnType<typeof setTimeout>;

export interface TimerHandle {
  clear(): void;
}

/** Lets a Node.js timer stop keeping the event loop alive. No-op in browsers. */
export function unrefTimer(id: unknown): void {
  if (typeof id === 'object' && id !== null) {
    const timer = id as { unref?: unknown };
    if (typeof timer.unref === 'function') {
      (timer as { unref(): void }).unref();
    }
  }
}

/**
 * `setTimeout` that supports delays longer than {@link MAX_TIMEOUT_MS} by
 * chaining timers, and can optionally be unref'd.
 */
export function setLongTimeout(callback: () => void, ms: number, unref = false): TimerHandle {
  let id: TimerId | undefined;
  let remaining = ms;

  const fire = (): void => {
    id = undefined;
    callback();
  };

  const schedule = (): void => {
    const chunk = Math.min(remaining, MAX_TIMEOUT_MS);
    remaining -= chunk;
    id = setTimeout(remaining > 0 ? schedule : fire, chunk);
    if (unref) {
      unrefTimer(id);
    }
  };

  schedule();

  return {
    clear(): void {
      if (id !== undefined) {
        clearTimeout(id);
        id = undefined;
      }
    },
  };
}

/** The error every cancelled/aborted operation rejects with. */
export function createCancelledError(signal?: AbortSignal): DelayError {
  const reason: unknown = signal?.reason;
  return new DelayError(
    'Delay was cancelled',
    DelayErrorCode.CANCELLED,
    reason !== undefined ? { reason } : undefined
  );
}

/** Runs a promise factory, turning a synchronous throw into a rejection. */
export function toPromise<T>(factory: () => Promise<T>): Promise<T> {
  try {
    return factory();
  } catch (error) {
    return Promise.reject(error);
  }
}
