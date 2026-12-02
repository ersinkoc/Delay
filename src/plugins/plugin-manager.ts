import {
  type DelayPlugin,
  type DelayInstance,
  type DelayOptions,
  type DelayFunction,
  DelayError,
  DelayErrorCode,
} from '../types/index.js';
import { createBasicDelay } from '../core/delay.js';
import { toPromise } from '../utils/timer.js';

export class PluginManager {
  private plugins: Map<string, DelayPlugin> = new Map();
  private delayInstance: DelayInstance | null = null;
  private pipeline: DelayFunction = createBasicDelay;

  setDelayInstance(instance: DelayInstance): void {
    this.delayInstance = instance;
  }

  /**
   * Runs the core delay through every registered plugin's `wrap` hook
   * (the most recently registered plugin is outermost).
   */
  run(ms: number, options?: DelayOptions): Promise<void> {
    return toPromise(() => this.pipeline(ms, options));
  }

  register(plugin: DelayPlugin): void {
    if (
      !plugin ||
      typeof plugin !== 'object' ||
      typeof plugin.name !== 'string' ||
      plugin.name === ''
    ) {
      throw new DelayError(
        'Plugin must be an object with a non-empty string "name"',
        DelayErrorCode.INVALID_OPTIONS,
        { plugin }
      );
    }

    if (this.plugins.has(plugin.name)) {
      throw new DelayError(
        `Plugin with name "${plugin.name}" is already registered`,
        DelayErrorCode.INVALID_OPTIONS,
        { pluginName: plugin.name }
      );
    }

    this.plugins.set(plugin.name, plugin);

    try {
      if (this.delayInstance && plugin.init) {
        plugin.init(this.delayInstance);
      }
      this.rebuildPipeline();
    } catch (error) {
      // A plugin whose setup failed must not stay half-registered (it would
      // block a retry with "already registered").
      this.plugins.delete(plugin.name);
      this.rebuildPipeline();
      throw error;
    }
  }

  unregister(pluginName: string): void {
    const plugin = this.plugins.get(pluginName);
    if (!plugin) {
      throw new DelayError(
        `Plugin with name "${pluginName}" is not registered`,
        DelayErrorCode.INVALID_OPTIONS,
        { pluginName }
      );
    }

    // Remove first so a throwing destroy() cannot leave the plugin active.
    this.plugins.delete(pluginName);
    this.rebuildPipeline();

    if (plugin.destroy) {
      plugin.destroy();
    }
  }

  get(pluginName: string): DelayPlugin | undefined {
    return this.plugins.get(pluginName);
  }

  has(pluginName: string): boolean {
    return this.plugins.has(pluginName);
  }

  list(): DelayPlugin[] {
    return Array.from(this.plugins.values());
  }

  clear(): void {
    const plugins = Array.from(this.plugins.values());
    this.plugins.clear();
    this.rebuildPipeline();

    for (const plugin of plugins) {
      if (plugin.destroy) {
        try {
          plugin.destroy();
        } catch (error) {
          console.error(`Error destroying plugin ${plugin.name}:`, error);
        }
      }
    }
  }

  initializeAll(): void {
    if (!this.delayInstance) {
      throw new DelayError('Delay instance not set', DelayErrorCode.INVALID_OPTIONS);
    }

    for (const plugin of this.plugins.values()) {
      if (plugin.init) {
        try {
          plugin.init(this.delayInstance);
        } catch (error) {
          console.error(`Error initializing plugin ${plugin.name}:`, error);
        }
      }
    }
  }

  private rebuildPipeline(): void {
    let pipeline: DelayFunction = createBasicDelay;
    for (const plugin of this.plugins.values()) {
      if (plugin.wrap) {
        pipeline = plugin.wrap(pipeline);
      }
    }
    this.pipeline = pipeline;
  }
}

export function createLoggingPlugin(): DelayPlugin {
  return {
    name: 'logging',
    version: '1.0.0',
    wrap(next: DelayFunction): DelayFunction {
      return (ms: number, options?: DelayOptions): Promise<void> => {
        // eslint-disable-next-line no-console
        console.log(`[delay] Starting delay of ${ms}ms`);
        const start = Date.now();

        return next(ms, options).then(() => {
          const actual = Date.now() - start;
          // eslint-disable-next-line no-console
          console.log(`[delay] Delay completed in ${actual}ms (target: ${ms}ms)`);
        });
      };
    },
    destroy(): void {
      // eslint-disable-next-line no-console
      console.log('[delay] Logging plugin destroyed');
    },
  };
}

export interface DelayMetrics {
  totalDelays: number;
  totalTime: number;
  averageDelay: number;
  minDelay: number;
  maxDelay: number;
}

export function createMetricsPlugin(): DelayPlugin {
  const emptyMetrics = (): DelayMetrics => ({
    totalDelays: 0,
    totalTime: 0,
    averageDelay: 0,
    minDelay: Infinity,
    maxDelay: 0,
  });
  const metrics = emptyMetrics();
  // Delays that ran to completion; the average is over these.
  let completedDelays = 0;
  let instance: Record<string, unknown> | undefined;

  return {
    name: 'metrics',
    version: '1.0.0',
    init(delay: DelayInstance): void {
      instance = delay as unknown as Record<string, unknown>;
      instance['getMetrics'] = (): DelayMetrics => ({ ...metrics });
    },
    wrap(next: DelayFunction): DelayFunction {
      return (ms: number, options?: DelayOptions): Promise<void> => {
        const start = Date.now();
        metrics.totalDelays++;
        metrics.minDelay = Math.min(metrics.minDelay, ms);
        metrics.maxDelay = Math.max(metrics.maxDelay, ms);

        return next(ms, options).then(() => {
          completedDelays++;
          metrics.totalTime += Date.now() - start;
          metrics.averageDelay = metrics.totalTime / completedDelays;
        });
      };
    },
    destroy(): void {
      Object.assign(metrics, emptyMetrics());
      completedDelays = 0;
      if (instance) {
        delete instance['getMetrics'];
        instance = undefined;
      }
    },
  };
}

export function createDebugPlugin(): DelayPlugin {
  let instance: Record<string, unknown> | undefined;

  return {
    name: 'debug',
    version: '1.0.0',
    init(delay: DelayInstance): void {
      // Add debug information to the delay instance
      instance = delay as unknown as Record<string, unknown>;
      const debugObj = {
        isDebugMode: true,
        logLevel: 'info' as 'debug' | 'info' | 'warn' | 'error',
        setLogLevel(level: 'debug' | 'info' | 'warn' | 'error'): void {
          debugObj.logLevel = level;
        },
        log(level: string, message: string, data?: unknown): void {
          if (debugObj.isDebugMode) {
            const consoleFn = (console as unknown as Record<string, unknown>)[level];
            if (typeof consoleFn === 'function') {
              if (data !== undefined) {
                (consoleFn as (...args: unknown[]) => void)(`[delay:${level}] ${message}`, data);
              } else {
                (consoleFn as (...args: unknown[]) => void)(`[delay:${level}] ${message}`);
              }
            }
          }
        },
      };
      instance['debug'] = debugObj;
    },
    destroy(): void {
      if (instance) {
        delete instance['debug'];
        instance = undefined;
      }
      // eslint-disable-next-line no-console
      console.log('[delay] Debug plugin destroyed');
    },
  };
}
