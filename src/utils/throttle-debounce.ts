import { type ThrottleOptions, type DebounceOptions } from '../types/index.js';
import { validateDelay } from './validation.js';

/**
 * Run the trailing call from a timer. Nobody can catch what it throws (or the
 * rejection of the promise it returns), so it is printed with `console.error`
 * instead of becoming an uncaught exception or an unhandled rejection. Calls
 * made inside the caller's own call (leading edge, flush()) still throw there.
 */
function runFromTimer(call: () => unknown): void {
  const report = (error: unknown): void => {
    console.error('[@oxog/delay] throttled/debounced function failed:', error);
  };
  try {
    const result = call();
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      (result as PromiseLike<unknown>).then(undefined, report);
    }
  } catch (error) {
    report(error);
  }
}

export function throttle<T extends (...args: never[]) => unknown>(
  fn: T,
  ms: number,
  options: ThrottleOptions = {}
): T {
  // A NaN/Infinity wait would re-arm a ~1ms timer forever without ever running the trailing call.
  // A negative wait keeps meaning 0, as it always has.
  ms = Math.max(0, ms);
  validateDelay(ms);
  const { leading = true, trailing = true } = options;

  let lastCallTime = 0;
  let lastInvokeTime = 0;
  let timerId: NodeJS.Timeout | number | undefined;
  let lastArgs: Parameters<T> | undefined;
  let lastThis: unknown;
  let result: ReturnType<T> | undefined = undefined;

  function invokeFunc(time: number): ReturnType<T> | undefined {
    if (!lastArgs) {
      return result;
    }

    const args = lastArgs;
    const thisArg = lastThis;

    lastArgs = undefined;
    lastThis = undefined;
    lastInvokeTime = time;
    result = fn.apply(thisArg, args) as ReturnType<T>;
    return result;
  }

  function leadingEdge(time: number): ReturnType<T> | undefined {
    lastInvokeTime = time;
    timerId = setTimeout(timerExpired, ms);
    return leading ? invokeFunc(time) : result;
  }

  function remainingWait(time: number): number {
    const timeSinceLastCall = time - lastCallTime;
    const timeSinceLastInvoke = time - lastInvokeTime;
    const timeWaiting = ms - timeSinceLastCall;

    return Math.min(timeWaiting, ms - timeSinceLastInvoke);
  }

  function shouldInvoke(time: number): boolean {
    const timeSinceLastCall = time - lastCallTime;
    const timeSinceLastInvoke = time - lastInvokeTime;

    return (
      lastCallTime === 0 ||
      timeSinceLastCall >= ms ||
      timeSinceLastCall < 0 ||
      timeSinceLastInvoke >= ms
    );
  }

  function timerExpired(): void {
    const time = Date.now();
    if (shouldInvoke(time)) {
      runFromTimer(() => trailingEdge(time));
    } else {
      timerId = setTimeout(timerExpired, remainingWait(time));
    }
  }

  function trailingEdge(time: number): ReturnType<T> | undefined {
    // flush() reaches here with the timer still pending
    clearTimeout(timerId);
    timerId = undefined;

    if (trailing && lastArgs) {
      return invokeFunc(time);
    }
    lastArgs = undefined;
    lastThis = undefined;
    return result;
  }

  function cancel(): void {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    lastInvokeTime = 0;
    lastArgs = undefined;
    lastCallTime = 0;
    lastThis = undefined;
    timerId = undefined;
  }

  function flush(): ReturnType<T> | undefined {
    return timerId === undefined ? result : trailingEdge(Date.now());
  }

  function throttled(this: unknown, ...args: Parameters<T>): ReturnType<T> | undefined {
    const time = Date.now();
    const isInvoking = shouldInvoke(time);

    // Store context for later invocation
    lastArgs = args;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    lastThis = this;
    lastCallTime = time;

    if (isInvoking) {
      if (timerId === undefined) {
        return leadingEdge(lastCallTime);
      }
      if (trailing) {
        // The timer fired late and is still pending: replace it, do not orphan it
        clearTimeout(timerId);
        timerId = setTimeout(timerExpired, ms);
        return invokeFunc(lastCallTime);
      }
    }
    if (timerId === undefined) {
      timerId = setTimeout(timerExpired, ms);
    }
    return result;
  }

  throttled.cancel = cancel;
  throttled.flush = flush;

  return throttled as unknown as T;
}

export function debounce<T extends (...args: never[]) => unknown>(
  fn: T,
  ms: number,
  options: DebounceOptions = {}
): T & { cancel(): void; flush(): void } {
  ms = Math.max(0, ms);
  validateDelay(ms);
  const { leading = false, trailing = true, maxWait } = options;

  let lastCallTime = 0;
  let lastInvokeTime = 0;
  let timerId: NodeJS.Timeout | number | undefined;
  let maxTimerId: NodeJS.Timeout | number | undefined;
  let lastArgs: Parameters<T> | undefined;
  let lastThis: unknown;
  let result: ReturnType<T> | undefined = undefined;

  function invokeFunc(time: number): ReturnType<T> | undefined {
    if (!lastArgs) {
      return result;
    }

    const args = lastArgs;
    const thisArg = lastThis;

    lastArgs = undefined;
    lastThis = undefined;
    lastInvokeTime = time;
    result = fn.apply(thisArg, args) as ReturnType<T>;
    return result;
  }

  function leadingEdge(time: number): ReturnType<T> | undefined {
    lastInvokeTime = time;
    timerId = setTimeout(timerExpired, ms);
    return leading ? invokeFunc(time) : result;
  }

  function remainingWait(time: number): number {
    const timeSinceLastCall = time - lastCallTime;
    const timeSinceLastInvoke = time - lastInvokeTime;
    const timeWaiting = ms - timeSinceLastCall;

    return maxWait === undefined
      ? timeWaiting
      : Math.min(timeWaiting, maxWait - timeSinceLastInvoke);
  }

  function shouldInvoke(time: number): boolean {
    const timeSinceLastCall = time - lastCallTime;
    const timeSinceLastInvoke = time - lastInvokeTime;

    return (
      lastCallTime === 0 ||
      timeSinceLastCall >= ms ||
      timeSinceLastCall < 0 ||
      (maxWait !== undefined && timeSinceLastInvoke >= maxWait)
    );
  }

  function timerExpired(): void {
    const time = Date.now();
    if (shouldInvoke(time)) {
      runFromTimer(() => trailingEdge(time));
    } else {
      timerId = setTimeout(timerExpired, remainingWait(time));
    }
  }

  function trailingEdge(time: number): ReturnType<T> | undefined {
    // flush() or the maxWait timer reach here with the other timer still pending
    clearTimeout(timerId);
    clearTimeout(maxTimerId);
    timerId = undefined;
    maxTimerId = undefined;

    if (trailing && lastArgs) {
      return invokeFunc(time);
    }
    lastArgs = undefined;
    lastThis = undefined;
    return result;
  }

  function cancel(): void {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (maxTimerId !== undefined) {
      clearTimeout(maxTimerId);
    }
    lastInvokeTime = 0;
    lastArgs = undefined;
    lastCallTime = 0;
    lastThis = undefined;
    timerId = undefined;
    maxTimerId = undefined;
  }

  function flush(): ReturnType<T> | undefined {
    return timerId === undefined ? result : trailingEdge(Date.now());
  }

  function debounced(this: unknown, ...args: Parameters<T>): ReturnType<T> | undefined {
    const time = Date.now();
    const isInvoking = shouldInvoke(time);

    // Store context for later invocation
    lastArgs = args;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    lastThis = this;
    lastCallTime = time;

    if (isInvoking) {
      if (timerId === undefined) {
        return leadingEdge(lastCallTime);
      }
      if (maxWait !== undefined) {
        // Replace both pending timers, do not orphan them
        clearTimeout(timerId);
        clearTimeout(maxTimerId);
        timerId = setTimeout(timerExpired, ms);
        // BUG-002 FIX: Calculate remaining maxWait time from last invoke, not full maxWait
        const timeSinceLastInvoke = time - lastInvokeTime;
        const remainingMaxWait = Math.max(0, maxWait - timeSinceLastInvoke);
        maxTimerId = setTimeout(timerExpired, remainingMaxWait);
        return leading ? invokeFunc(lastCallTime) : result;
      }
    }
    if (timerId === undefined) {
      timerId = setTimeout(timerExpired, ms);
    }
    return result;
  }

  debounced.cancel = cancel;
  debounced.flush = flush;

  return debounced as unknown as T & { cancel(): void; flush(): void };
}
