import { type RepeatController, type RepeatOptions } from '../types/index.js';
import { validateFunction, validateDelay } from '../utils/validation.js';
import { type TimerHandle, setLongTimeout } from '../utils/timer.js';

export function createRepeatDelay<T>(
  fn: () => T | Promise<T>,
  interval: number,
  options: RepeatOptions = {}
): RepeatController {
  validateFunction(fn, 'repeat function');
  validateDelay(interval);

  const { onError, stopOnError = false, unref = false } = options;
  let isRunning = true;
  let isPaused = false;
  let timer: TimerHandle | undefined;

  const executeNext = async (): Promise<void> => {
    if (!isRunning) {
      return;
    }

    if (!isPaused) {
      try {
        await fn();
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));

        // Call error handler if provided
        if (onError) {
          const logHandlerError = (handlerError: unknown): void => {
            console.error('Error in repeat error handler:', handlerError);
          };
          try {
            const result: unknown = onError(err);
            // An async handler that rejects is logged like one that throws
            if (result instanceof Promise) result.catch(logHandlerError);
          } catch (handlerError) {
            logHandlerError(handlerError);
          }
        } else {
          // Default behavior: log to console
          console.error('Error in repeat function:', err);
        }

        // Stop if requested
        if (stopOnError) {
          isRunning = false;
          return;
        }
      }
    }

    if (isRunning) {
      // Chained so intervals above the 32-bit setTimeout limit do not fire every ~1ms.
      timer = setLongTimeout(() => void executeNext(), interval, unref);
    }
  };

  // Start the first execution
  void executeNext();

  return {
    stop(): void {
      isRunning = false;
      timer?.clear();
      timer = undefined;
    },

    pause(): void {
      isPaused = true;
    },

    resume(): void {
      isPaused = false;
    },

    isPaused(): boolean {
      return isPaused;
    },

    isStopped(): boolean {
      return !isRunning;
    },
  };
}
