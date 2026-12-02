import {
  type CancellableDelay,
  type DelayOptions,
  DelayError,
  DelayErrorCode,
} from '../types/index.js';
import { createBasicDelay } from './delay.js';

export function createCancellableDelay<T = void>(
  ms: number,
  options: DelayOptions = {}
): CancellableDelay<T> {
  const controller = new AbortController();
  const outerSignal = options.signal;
  let isCancelled = false;
  let isSettled = false;

  const abortHandler = (): void => {
    if (!isSettled) {
      isCancelled = true;
      controller.abort(outerSignal?.reason);
    }
  };

  const delayPromise = createBasicDelay(ms, {
    ...options,
    signal: controller.signal,
  }) as Promise<T>;

  // Track settlement (and stop listening to the caller's signal). Attaching a
  // rejection handler here also means a cancelled delay nobody awaits does not
  // surface as an unhandled rejection; awaiting it still rejects.
  delayPromise.then(
    () => {
      isSettled = true;
      outerSignal?.removeEventListener('abort', abortHandler);
    },
    () => {
      isSettled = true;
      outerSignal?.removeEventListener('abort', abortHandler);
    }
  );

  const cancellablePromise = Object.assign(delayPromise, {
    cancel(): void {
      if (!isCancelled && !isSettled) {
        isCancelled = true;
        controller.abort();
      }
    },

    isCancelled(): boolean {
      return isCancelled;
    },
  });

  if (outerSignal) {
    if (outerSignal.aborted) {
      abortHandler();
    } else {
      outerSignal.addEventListener('abort', abortHandler, { once: true });
    }
  }

  return cancellablePromise;
}

export class CancellationToken {
  private _isCancelled = false;
  private _callbacks: (() => void)[] = [];

  get isCancelled(): boolean {
    return this._isCancelled;
  }

  cancel(): void {
    if (!this._isCancelled) {
      this._isCancelled = true;
      this._callbacks.forEach((callback) => {
        try {
          callback();
        } catch (error) {
          // Ignore callback errors to prevent one bad callback from affecting others
          console.error('Error in cancellation callback:', error);
        }
      });
      this._callbacks.length = 0;
    }
  }

  onCancel(callback: () => void): void {
    if (this._isCancelled) {
      callback();
    } else {
      this._callbacks.push(callback);
    }
  }

  throwIfCancelled(): void {
    if (this._isCancelled) {
      throw new DelayError('Operation was cancelled', DelayErrorCode.CANCELLED);
    }
  }
}
