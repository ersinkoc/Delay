# Plugin Development Guide

Plugins extend the shared `delay` instance. They can add properties to it,
intercept plain delays, and clean up after themselves.

## Table of Contents

- [Plugin Architecture](#plugin-architecture)
- [Creating a Basic Plugin](#creating-a-basic-plugin)
- [Plugin Interface](#plugin-interface)
- [Plugin Lifecycle](#plugin-lifecycle)
- [Built-in Plugins](#built-in-plugins)
- [Advanced Plugin Examples](#advanced-plugin-examples)
- [Testing Plugins](#testing-plugins)
- [Publishing Plugins](#publishing-plugins)

## Plugin Architecture

- `delay.use(plugin)` registers a plugin; `delay.unuse(name)` removes it.
- `init(delay)` receives the callable `delay` function itself, so a plugin can
  add properties (`delay.getMetrics = …`) or replace helper methods
  (`delay.retry = …`).
- `wrap(next)` intercepts the core delay used by `delay(ms)`,
  `delay.ms/seconds/minutes/hours/days`, `delay.for`, `delay.random` and
  `delay.between`. It receives the next function in the chain and returns a
  replacement. The most recently registered plugin is the outermost wrapper.
- `destroy()` runs on `delay.unuse(name)`; undo anything `init` added there.

The `delay` callable itself cannot be replaced (it is the object your code
imported), which is why interception goes through `wrap`.

## Creating a Basic Plugin

```typescript
import delay, { DelayPlugin } from '@oxog/delay';

export function createSimpleLoggingPlugin(): DelayPlugin {
  return {
    name: 'simple-logging',
    version: '1.0.0',
    wrap(next) {
      return async (ms, options) => {
        console.log(`Starting delay: ${ms}ms`);
        const start = Date.now();
        await next(ms, options);
        console.log(`Delay completed: ${Date.now() - start}ms (expected: ${ms}ms)`);
      };
    },
    destroy() {
      console.log('Simple logging plugin destroyed');
    },
  };
}

delay.use(createSimpleLoggingPlugin());
await delay(100); // logs start and completion
delay.unuse('simple-logging');
```

## Plugin Interface

```typescript
interface DelayPlugin {
  name: string;                                // Unique, non-empty
  version: string;
  init?(delay: DelayInstance): void;
  wrap?(next: DelayFunction): DelayFunction;
  destroy?(): void;
}

type DelayFunction = (ms: number, options?: DelayOptions) => Promise<void>;
```

A `wrap` function must return a promise; call `next(ms, options)` to run the
actual delay (or a different duration, if that is the point of the plugin).
Errors thrown synchronously by a wrapper are turned into rejections.

## Plugin Lifecycle

### 1. Registration

`delay.use(plugin)` throws `DelayError` (`INVALID_OPTIONS`) if the plugin has no
name or a plugin with the same name is already registered.

### 2. Initialization

`init(delay)` runs immediately during `use()`. If it throws, the plugin is
removed again and the error propagates, so you can fix the problem and call
`use()` again.

### 3. Operation

From then on, every plain delay runs through the plugin's `wrap` hook.

### 4. Destruction

`delay.unuse(name)` unregisters the plugin (its `wrap` stops applying at once)
and then calls `destroy()`. If `destroy()` throws, the plugin is still removed
and the error propagates.

## Built-in Plugins

```typescript
import delay, { createLoggingPlugin, createMetricsPlugin, createDebugPlugin } from '@oxog/delay';
```

### Logging Plugin

`createLoggingPlugin()` logs `[delay] Starting delay of <ms>ms` and
`[delay] Delay completed in <actual>ms (target: <ms>ms)` via `console.log`.

### Metrics Plugin

`createMetricsPlugin()` adds `delay.getMetrics()`, returning
`{ totalDelays, totalTime, averageDelay, minDelay, maxDelay }`.
`totalDelays` counts every started delay; `averageDelay` is over delays that
completed. `delay.unuse('metrics')` removes `getMetrics` and resets the numbers.

### Debug Plugin

`createDebugPlugin()` adds `delay.debug` with `isDebugMode`, `logLevel`,
`setLogLevel(level)` and `log(level, message, data?)`. Removed on `unuse`.

## Advanced Plugin Examples

### Performance Monitoring Plugin

```typescript
import { DelayPlugin } from '@oxog/delay';

export function createPerformancePlugin(thresholdMs = 50): DelayPlugin {
  const slow: Array<{ target: number; actual: number }> = [];
  let instance: Record<string, unknown> | undefined;

  return {
    name: 'performance',
    version: '1.0.0',
    init(delay) {
      instance = delay as unknown as Record<string, unknown>;
      instance['getSlowDelays'] = () => [...slow];
    },
    wrap(next) {
      return async (ms, options) => {
        const start = performance.now();
        await next(ms, options);
        const actual = performance.now() - start;
        if (actual - ms > thresholdMs) {
          slow.push({ target: ms, actual });
        }
      };
    },
    destroy() {
      if (instance) delete instance['getSlowDelays'];
      slow.length = 0;
    },
  };
}
```

### Retry Statistics Plugin

```typescript
export function createRetryStatsPlugin() {
  const stats = new Map();
  
  return {
    name: 'retry-stats',
    version: '1.0.0',
    description: 'Collects retry operation statistics',
    
    init(delayInstance) {
      const originalRetry = delayInstance.retry;
      
      delayInstance.retry = async (fn, options = {}) => {
        const startTime = Date.now();
        const functionName = fn.name || 'anonymous';
        
        if (!stats.has(functionName)) {
          stats.set(functionName, {
            totalCalls: 0,
            totalSuccesses: 0,
            totalFailures: 0,
            totalAttempts: 0,
            averageAttempts: 0,
            totalTime: 0
          });
        }
        
        const stat = stats.get(functionName);
        stat.totalCalls++;
        
        let attempts = 0;
        const wrappedOptions = {
          ...options,
          onRetry: (error, attempt) => {
            attempts = attempt;
            if (options.onRetry) {
              options.onRetry(error, attempt);
            }
          }
        };
        
        try {
          const result = await originalRetry.call(delayInstance, fn, wrappedOptions);
          const endTime = Date.now();
          
          stat.totalSuccesses++;
          stat.totalAttempts += Math.max(1, attempts);
          stat.totalTime += endTime - startTime;
          stat.averageAttempts = stat.totalAttempts / stat.totalCalls;
          
          return result;
        } catch (error) {
          const endTime = Date.now();
          
          stat.totalFailures++;
          stat.totalAttempts += attempts || options.attempts || 1;
          stat.totalTime += endTime - startTime;
          stat.averageAttempts = stat.totalAttempts / stat.totalCalls;
          
          throw error;
        }
      };
      
      // Add stats access
      delayInstance.getRetryStats = (functionName) => {
        if (functionName) {
          return stats.get(functionName);
        }
        return Object.fromEntries(stats);
      };
    },
    
    destroy() {
      stats.clear();
    }
  };
}
```

### Circuit Breaker Plugin

```typescript
export function createCircuitBreakerPlugin(options = {}) {
  const {
    failureThreshold = 5,
    resetTimeout = 60000,
    monitoredMethods = ['retry']
  } = options;
  
  const circuits = new Map();
  
  function getCircuitState(key) {
    if (!circuits.has(key)) {
      circuits.set(key, {
        state: 'CLOSED',  // CLOSED, OPEN, HALF_OPEN
        failureCount: 0,
        lastFailureTime: null,
        successCount: 0
      });
    }
    return circuits.get(key);
  }
  
  function shouldAllowRequest(circuit) {
    if (circuit.state === 'CLOSED') return true;
    if (circuit.state === 'OPEN') {
      return Date.now() - circuit.lastFailureTime > resetTimeout;
    }
    return true; // HALF_OPEN allows one request
  }
  
  function onSuccess(circuit) {
    circuit.failureCount = 0;
    circuit.state = 'CLOSED';
    if (circuit.state === 'HALF_OPEN') {
      circuit.successCount++;
    }
  }
  
  function onFailure(circuit) {
    circuit.failureCount++;
    circuit.lastFailureTime = Date.now();
    
    if (circuit.failureCount >= failureThreshold) {
      circuit.state = 'OPEN';
    }
  }
  
  return {
    name: 'circuit-breaker',
    version: '1.0.0',
    description: 'Implements circuit breaker pattern for retry operations',
    
    init(delayInstance) {
      // Wrap retry method
      if (monitoredMethods.includes('retry')) {
        const originalRetry = delayInstance.retry;
        
        delayInstance.retry = async (fn, options = {}) => {
          const circuitKey = fn.name || 'anonymous';
          const circuit = getCircuitState(circuitKey);
          
          if (!shouldAllowRequest(circuit)) {
            throw new Error(`Circuit breaker is OPEN for ${circuitKey}`);
          }
          
          try {
            const result = await originalRetry.call(delayInstance, fn, options);
            onSuccess(circuit);
            return result;
          } catch (error) {
            onFailure(circuit);
            throw error;
          }
        };
      }
      
      // Add circuit breaker status
      delayInstance.getCircuitStatus = (key) => {
        if (key) {
          return circuits.get(key);
        }
        return Object.fromEntries(circuits);
      };
    },
    
    destroy() {
      circuits.clear();
    }
  };
}
```

## Testing Plugins

### Unit Testing

```typescript
import { createSimpleLoggingPlugin } from './simple-logging-plugin';
import delay from '@oxog/delay';

describe('SimpleLoggingPlugin', () => {
  let consoleSpy;
  
  beforeEach(() => {
    consoleSpy = jest.spyOn(console, 'log').mockImplementation();
  });
  
  afterEach(() => {
    consoleSpy.mockRestore();
  });
  
  it('should log delay operations', async () => {
    const plugin = createSimpleLoggingPlugin();
    delay.use(plugin);
    
    await delay(100);
    
    expect(consoleSpy).toHaveBeenCalledWith('Starting delay: 100ms');
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringMatching(/Delay completed: \d+ms \(expected: 100ms\)/)
    );
  });
  
  it('should cleanup on destroy', () => {
    const plugin = createSimpleLoggingPlugin();
    delay.use(plugin);
    
    // Unregister plugin
    delay.unuse('simple-logging');
    
    expect(consoleSpy).toHaveBeenCalledWith('Simple logging plugin destroyed');
  });
});
```

### Integration Testing

```typescript
describe('Plugin Integration', () => {
  it('should work with multiple plugins', async () => {
    const loggingPlugin = createLoggingPlugin();
    const metricsPlugin = createMetricsPlugin();
    
    delay.use(loggingPlugin);
    delay.use(metricsPlugin);
    
    await delay(100);
    
    const metrics = (delay as any).getMetrics();
    expect(metrics.totalDelays).toBe(1);
  });
  
  it('should handle plugin errors gracefully', async () => {
    const faultyPlugin = {
      name: 'faulty',
      version: '1.0.0',
      init() {
        throw new Error('Plugin initialization failed');
      }
    };
    
    // use() rethrows the init error and does not keep the plugin registered
    expect(() => delay.use(faultyPlugin)).toThrow('Plugin initialization failed');

    // Delay still works
    await expect(delay(100)).resolves.toBeUndefined();
  });
});
```

## Publishing Plugins

### Package Structure

```
my-delay-plugin/
├── src/
│   ├── index.ts
│   └── plugin.ts
├── dist/
├── test/
├── package.json
├── README.md
└── LICENSE
```

### package.json

```json
{
  "name": "@myorg/delay-plugin-example",
  "version": "1.0.0",
  "description": "Example plugin for @oxog/delay",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "keywords": ["delay", "plugin", "timer"],
  "peerDependencies": {
    "@oxog/delay": "^1.0.0"
  },
  "devDependencies": {
    "@oxog/delay": "^1.0.0",
    "typescript": "^5.0.0"
  }
}
```

### README Template

```markdown
# @myorg/delay-plugin-example

Example plugin for @oxog/delay.

## Installation

```bash
npm install @oxog/delay @myorg/delay-plugin-example
```

## Usage

```typescript
import delay from '@oxog/delay';
import { createExamplePlugin } from '@myorg/delay-plugin-example';

delay.use(createExamplePlugin({
  // Plugin options
}));
```

## API

### createExamplePlugin(options)

Creates an instance of the example plugin.

#### Options

- `option1` (boolean): Description of option1
- `option2` (number): Description of option2

## License

MIT
```

### Publishing Checklist

1. ✅ Plugin follows the DelayPlugin interface
2. ✅ Plugin has comprehensive tests
3. ✅ Plugin has TypeScript definitions
4. ✅ Plugin handles errors gracefully
5. ✅ Plugin cleans up resources in destroy()
6. ✅ Documentation is complete
7. ✅ Peer dependency on @oxog/delay is specified
8. ✅ Version follows semantic versioning

---

For more examples, see the [built-in plugins](../src/plugins/) in the @oxog/delay repository.