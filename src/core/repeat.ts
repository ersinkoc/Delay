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
          try {
            onError(err);
          } catch (handlerError) {
            console.error('Error in repeat error handler:', handlerError);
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

export function createIntervalDelay<T>(
  fn: () => T | Promise<T>,
  interval: number,
  options: RepeatOptions = {}
): RepeatController {
  validateFunction(fn, 'interval function');
  validateDelay(interval);

  const { onError, stopOnError = false } = options;
  let isRunning = true;
  let isPaused = false;
  let intervalId: NodeJS.Timeout | number | undefined;

  const wrappedFn = async (): Promise<void> => {
    if (!isPaused && isRunning) {
      try {
        await fn();
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));

        // Call error handler if provided
        if (onError) {
          try {
            onError(err);
          } catch (handlerError) {
            console.error('Error in interval error handler:', handlerError);
          }
        } else {
          // Default behavior: log to console
          console.error('Error in interval function:', err);
        }

        // Stop if requested
        if (stopOnError) {
          isRunning = false;
          if (intervalId !== undefined) {
            clearInterval(intervalId);
            intervalId = undefined;
          }
        }
      }
    }
  };

  // wrappedFn handles its own errors, so the returned promise never rejects.
  intervalId = setInterval(() => void wrappedFn(), interval);

  return {
    stop(): void {
      isRunning = false;
      if (intervalId !== undefined) {
        clearInterval(intervalId);
        intervalId = undefined;
      }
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

export class RepeatManager {
  private controllers: Set<RepeatController> = new Set();

  add(controller: RepeatController): void {
    this.controllers.add(controller);
  }

  stopAll(): void {
    this.controllers.forEach(controller => controller.stop());
    this.controllers.clear();
  }

  pauseAll(): void {
    this.controllers.forEach(controller => controller.pause());
  }

  resumeAll(): void {
    this.controllers.forEach(controller => controller.resume());
  }

  getActiveCount(): number {
    return Array.from(this.controllers).filter(c => !c.isStopped()).length;
  }

  cleanup(): void {
    this.controllers.forEach(controller => {
      if (controller.isStopped()) {
        this.controllers.delete(controller);
      }
    });
  }
}