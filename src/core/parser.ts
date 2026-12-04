import { type DelayOptions, DelayError, DelayErrorCode } from '../types/index.js';
import { parseTimeString, parseTimeUntil } from '../utils/time.js';
import { createBasicDelay } from './delay.js';
import { type TimerId, createCancelledError, toPromise, unrefTimer } from '../utils/timer.js';

export function forDelay(timeString: string, options?: DelayOptions): Promise<void> {
  return toPromise(() => createBasicDelay(parseTimeString(timeString), options));
}

export function untilDelay(
  target: Date | string | (() => boolean),
  options?: DelayOptions
): Promise<void> {
  return toPromise(() => untilDelayUnsafe(target, options));
}

function untilDelayUnsafe(
  target: Date | string | (() => boolean),
  options?: DelayOptions
): Promise<void> {
  if (typeof target === 'function') {
    return conditionalDelay(target, true, 'delay.until()', options);
  }

  if (target instanceof Date) {
    if (Number.isNaN(target.getTime())) {
      throw new DelayError('Invalid Date passed to delay.until()', DelayErrorCode.INVALID_TIME, {
        target: String(target),
      });
    }
    const delay = target.getTime() - Date.now();
    if (delay < 0) {
      console.warn(
        `delay.until() target date is in the past by ${Math.abs(delay)}ms, resolving immediately`
      );
    }
    const ms = Math.max(0, delay);
    return createBasicDelay(ms, options);
  }

  if (typeof target === 'string') {
    const ms = parseTimeUntil(target);
    return createBasicDelay(ms, options);
  }

  throw new DelayError('Invalid target type for until delay', DelayErrorCode.INVALID_OPTIONS, {
    target: typeof target,
  });
}

export function whileDelay(predicate: () => boolean, options?: DelayOptions): Promise<void> {
  return conditionalDelay(predicate, false, 'delay.while()', options);
}

/** Polls `predicate` until it returns `resolveWhen` (truthy for until, falsy for while). */
async function conditionalDelay(
  predicate: () => boolean,
  resolveWhen: boolean,
  name: string,
  options: DelayOptions = {}
): Promise<void> {
  const checkInterval = 50; // Check every 50ms
  const { signal, unref = false } = options;

  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createCancelledError(signal));
      return;
    }

    let timeoutId: TimerId | undefined;
    let isSettled = false;

    const cleanup = (): void => {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const check = (): void => {
      if (isSettled) {
        return;
      }

      if (signal?.aborted) {
        isSettled = true;
        cleanup();
        reject(createCancelledError(signal));
        return;
      }

      try {
        const value: unknown = predicate();
        // A promise is always truthy: an async predicate would make until()
        // resolve at once and while() poll forever, whatever it resolves to.
        if (typeof (value as { then?: unknown } | null)?.then === 'function') {
          // The promise is rejected as invalid; its own rejection must not
          // surface as an unhandled rejection on top of that.
          Promise.resolve(value).catch(() => undefined);
          throw new DelayError(
            `${name} predicate returned a promise; it must return a boolean synchronously`,
            DelayErrorCode.INVALID_OPTIONS,
            { predicate: name }
          );
        }
        if (Boolean(value) === resolveWhen) {
          isSettled = true;
          cleanup();
          resolve();
          return;
        }
      } catch (error) {
        isSettled = true;
        cleanup();
        reject(error);
        return;
      }

      timeoutId = setTimeout(check, checkInterval);
      if (unref) {
        unrefTimer(timeoutId);
      }
    };

    const handleAbort = (): void => {
      if (!isSettled) {
        isSettled = true;
        cleanup();
        reject(createCancelledError(signal));
      }
    };

    signal?.addEventListener('abort', handleAbort);

    // Start checking
    check();
  });
}
