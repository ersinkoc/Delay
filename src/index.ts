import {
  type DelayInstance,
  type DelayOptions,
  type CancellableDelay,
  type RetryOptions,
  type RepeatController,
  type RepeatOptions,
  type RandomDelayOptions,
  type BatchDelayOptions,
  type ThrottleOptions,
  type DebounceOptions,
  type DelayPlugin,
  type BatchScheduler,
  type TimeoutOptions,
} from './types/index.js';

import { createCancellableDelay } from './core/cancellable.js';
import { untilDelay, whileDelay } from './core/parser.js';
import { retryDelay } from './core/retry.js';
import { createRepeatDelay } from './core/repeat.js';
import { createBatchScheduler, preciseDelay } from './core/scheduler.js';

import { addJitter, randomBetween } from './utils/random.js';
import { throttle, debounce } from './utils/throttle-debounce.js';
import { raceWithTimeout, createTimeoutPromise, minimumDelay } from './utils/promise.js';
import { nextFrame, idle } from './utils/browser.js';
import { parseTimeString, TIME_UNITS } from './utils/time.js';
import { toPromise } from './utils/timer.js';

import { PluginManager } from './plugins/plugin-manager.js';

// Builds the callable `delay` function with its helper methods. Every plain
// delay (`delay(ms)`, the unit helpers, `for`, `random`, `between`) goes
// through the plugin manager so plugins registered with `use()` can wrap it.
function createDelayInstance(): DelayInstance {
  const pluginManager = new PluginManager();
  const run = (ms: number, options?: DelayOptions): Promise<void> => pluginManager.run(ms, options);

  // Omit<> keeps the methods but drops the call signature, so each one is checked.
  const methods: Omit<DelayInstance, never> = {
    ms: (milliseconds: number, options?: DelayOptions): Promise<void> => run(milliseconds, options),
    seconds: (seconds: number, options?: DelayOptions): Promise<void> =>
      run(seconds * TIME_UNITS.s, options),
    minutes: (minutes: number, options?: DelayOptions): Promise<void> =>
      run(minutes * TIME_UNITS.m, options),
    hours: (hours: number, options?: DelayOptions): Promise<void> =>
      run(hours * TIME_UNITS.h, options),
    days: (days: number, options?: DelayOptions): Promise<void> =>
      run(days * TIME_UNITS.d, options),

    // Human-friendly syntax
    for: (timeString: string, options?: DelayOptions): Promise<void> =>
      toPromise(() => run(parseTimeString(timeString), options)),
    until: (target: Date | string | (() => boolean), options?: DelayOptions): Promise<void> =>
      untilDelay(target, options),
    while: (predicate: () => boolean, options?: DelayOptions): Promise<void> =>
      whileDelay(predicate, options),

    cancellable: <T = void>(ms: number, options?: DelayOptions): CancellableDelay<T> =>
      createCancellableDelay<T>(ms, options),
    retry: <T>(fn: () => T | Promise<T>, options: RetryOptions): Promise<T> =>
      retryDelay(fn, options),
    repeat: <T>(
      fn: () => T | Promise<T>,
      interval: number,
      options?: RepeatOptions
    ): RepeatController => createRepeatDelay(fn, interval, options),

    // Randomization
    random: (ms: number, options: RandomDelayOptions = {}): Promise<void> =>
      toPromise(() => run(addJitter(ms, options.jitter ?? 0.1))),
    between: (min: number, max: number): Promise<void> =>
      toPromise(() => run(randomBetween(min, max))),

    // Performance features
    precise: (ms: number): Promise<void> => preciseDelay(ms),
    batch: (options?: BatchDelayOptions): BatchScheduler => createBatchScheduler(options),

    // Promise utilities
    race: <T>(promises: Promise<T>[], timeout: number, timeoutError?: Error): Promise<T> =>
      raceWithTimeout(promises, timeout, timeoutError),
    timeout: (ms: number, error?: Error, options?: TimeoutOptions): Promise<never> =>
      createTimeoutPromise<never>(ms, error, options),
    minimum: <T>(promise: Promise<T>, ms: number): Promise<T> => minimumDelay(promise, ms),

    // Utility methods
    throttle: <T extends (...args: never[]) => unknown>(
      fn: T,
      ms: number,
      options?: ThrottleOptions
    ): T => throttle(fn, ms, options),
    debounce: <T extends (...args: never[]) => unknown>(
      fn: T,
      ms: number,
      options?: DebounceOptions
    ): T & { cancel(): void; flush(): void } => debounce(fn, ms, options),

    nextFrame: (): Promise<number> => nextFrame(),
    idle: (options?: IdleRequestOptions): Promise<IdleDeadline> => idle(options),

    // Plugin system
    use: (plugin: DelayPlugin): void => pluginManager.register(plugin),
    unuse: (pluginName: string): void => pluginManager.unregister(pluginName),
  };

  const delay: DelayInstance = Object.assign(
    (ms: number, options?: DelayOptions): Promise<void> => run(ms, options),
    methods
  );

  pluginManager.setDelayInstance(delay);
  return delay;
}

// Create the default instance
const delay = createDelayInstance();

// Export both the instance and types
export default delay;
export { delay };

// Export types for TypeScript users
export type {
  DelayInstance,
  DelayOptions,
  CancellableDelay,
  RetryOptions,
  RepeatController,
  RandomDelayOptions,
  BatchDelayOptions,
  ThrottleOptions,
  DebounceOptions,
  DelayPlugin,
  DelayFunction,
  BatchScheduler,
  ProgressCallback,
  TimeUnit,
  TimeoutOptions,
  RepeatOptions,
} from './types/index.js';

// Export error types
export { DelayError, DelayErrorCode } from './types/index.js';

// Export utility functions for advanced use cases
export { createBasicDelay } from './core/delay.js';
export { createCancellableDelay } from './core/cancellable.js';
export { retryDelay } from './core/retry.js';
export { createRepeatDelay } from './core/repeat.js';
export { createBatchScheduler, preciseDelay } from './core/scheduler.js';
export { throttle, debounce } from './utils/throttle-debounce.js';
export { addJitter, randomBetween, calculateBackoffDelay } from './utils/random.js';
export {
  parseTimeString,
  parseTimeUntil,
  convertToMs,
  getHighResolutionTime,
} from './utils/time.js';
export {
  nextFrame,
  idle,
  waitForDOMReady,
  waitForWindowLoad,
  getEnvironmentCapabilities,
} from './utils/browser.js';
export {
  PluginManager,
  createLoggingPlugin,
  createMetricsPlugin,
  createDebugPlugin,
} from './plugins/plugin-manager.js';
export type { DelayMetrics } from './plugins/plugin-manager.js';
