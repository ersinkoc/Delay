export interface DelayOptions {
  /** Cancels the delay; it then rejects with a `DelayError` (`DELAY_CANCELLED`). */
  signal?: AbortSignal;
  /** Called every `progressInterval` ms with the elapsed and total time. */
  onProgress?: ProgressCallback;
  /** Interval between progress callbacks in ms (positive, default 100). */
  progressInterval?: number;
  /**
   * Node.js only: do not keep the process alive just for this timer
   * (calls `timer.unref()`). Ignored in browsers. Default `false`.
   */
  unref?: boolean;
}

export interface TimeoutOptions {
  /** Clears the timer; the timeout promise then rejects with `DELAY_CANCELLED`. */
  signal?: AbortSignal;
  /** Node.js only: do not keep the process alive just for this timer. */
  unref?: boolean;
}

/** Signature of the core delay function that plugins can wrap. */
export type DelayFunction = (ms: number, options?: DelayOptions) => Promise<void>;

export type ProgressCallback = (elapsed: number, total: number) => void;

export interface CancellableDelay<T = void> extends Promise<T> {
  cancel(): void;
  isCancelled(): boolean;
}

export interface RetryOptions {
  attempts: number;
  delay: number | ((attempt: number) => number);
  backoff?: 'linear' | 'exponential';
  backoffFactor?: number;
  maxDelay?: number;
  onRetry?: (error: Error, attempt: number) => void;
  retryIf?: (error: Error) => boolean;
  /**
   * Cancels the retry: an already-aborted signal rejects before the first
   * attempt, and aborting during an attempt or a wait rejects right away with
   * a `DelayError` of code `CANCELLED` (like `delay(ms, { signal })`).
   */
  signal?: AbortSignal;
}

export interface RepeatOptions {
  onError?: (error: Error) => void;
  stopOnError?: boolean;
  /** Node.js only: do not keep the process alive just for the repeat timer. */
  unref?: boolean;
}

export interface RepeatController {
  stop(): void;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  isStopped(): boolean;
}

export interface RandomDelayOptions {
  jitter?: number;
}

export interface BatchDelayOptions {
  maxBatchSize?: number;
  batchWindow?: number;
}

export interface ThrottleOptions {
  leading?: boolean;
  trailing?: boolean;
}

export interface DebounceOptions {
  leading?: boolean;
  trailing?: boolean;
  maxWait?: number;
}

export type TimeUnit =
  'ms' | 'milliseconds' | 'seconds' | 's' | 'minutes' | 'm' | 'hours' | 'h' | 'days' | 'd';

export interface TimeString {
  value: number;
  unit: TimeUnit;
}

export interface DelayPlugin {
  name: string;
  version: string;
  /** Called with the callable `delay` instance when the plugin is registered. */
  init?(delay: DelayInstance): void;
  /**
   * Wraps the core delay used by `delay(ms)`, `delay.ms/seconds/minutes/hours/days`,
   * `delay.for`, `delay.random` and `delay.between`. Return a function that calls `next`.
   */
  wrap?(next: DelayFunction): DelayFunction;
  /** Called when the plugin is unregistered (`delay.unuse(name)`). */
  destroy?(): void;
}

export interface DelayInstance {
  (ms: number, options?: DelayOptions): Promise<void>;
  ms(milliseconds: number, options?: DelayOptions): Promise<void>;
  seconds(seconds: number, options?: DelayOptions): Promise<void>;
  minutes(minutes: number, options?: DelayOptions): Promise<void>;
  hours(hours: number, options?: DelayOptions): Promise<void>;
  days(days: number, options?: DelayOptions): Promise<void>;
  for(timeString: string, options?: DelayOptions): Promise<void>;
  until(target: Date | string | (() => boolean), options?: DelayOptions): Promise<void>;
  while(predicate: () => boolean, options?: DelayOptions): Promise<void>;
  cancellable<T = void>(ms: number, options?: DelayOptions): CancellableDelay<T>;
  retry<T>(fn: () => T | Promise<T>, options: RetryOptions): Promise<T>;
  repeat<T>(fn: () => T | Promise<T>, interval: number, options?: RepeatOptions): RepeatController;
  random(ms: number, options?: RandomDelayOptions): Promise<void>;
  between(min: number, max: number): Promise<void>;
  precise(ms: number): Promise<void>;
  batch(options?: BatchDelayOptions): BatchScheduler;
  race<T>(promises: Promise<T>[], timeout: number, timeoutError?: Error): Promise<T>;
  timeout(ms: number, error?: Error, options?: TimeoutOptions): Promise<never>;
  minimum<T>(promise: Promise<T>, ms: number): Promise<T>;
  throttle<T extends (...args: never[]) => unknown>(
    fn: T,
    ms: number,
    options?: ThrottleOptions
  ): T;
  debounce<T extends (...args: never[]) => unknown>(
    fn: T,
    ms: number,
    options?: DebounceOptions
  ): T & { cancel(): void; flush(): void };
  nextFrame(): Promise<number>;
  idle(options?: IdleRequestOptions): Promise<IdleDeadline>;
  use(plugin: DelayPlugin): void;
  unuse(pluginName: string): void;
}

export interface BatchScheduler {
  add(ms: number): Promise<void>;
  flush(): void;
  clear(): void;
}

export class DelayError extends Error {
  constructor(
    message: string,
    public code: DelayErrorCode,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'DelayError';
    Object.setPrototypeOf(this, DelayError.prototype);
  }
}

export enum DelayErrorCode {
  CANCELLED = 'DELAY_CANCELLED',
  INVALID_TIME = 'INVALID_TIME',
  INVALID_TIME_STRING = 'INVALID_TIME_STRING',
  NEGATIVE_DELAY = 'NEGATIVE_DELAY',
  TIMEOUT = 'TIMEOUT',
  RETRY_EXHAUSTED = 'RETRY_EXHAUSTED',
  INVALID_OPTIONS = 'INVALID_OPTIONS',
  UNSUPPORTED_ENVIRONMENT = 'UNSUPPORTED_ENVIRONMENT',
}
