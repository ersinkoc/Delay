# Changelog

## [Unreleased]

### Fixed
- **A throttled or debounced function that failed in its timer crashed the process.** When the
  trailing call ran from the timer, a throw became an uncaught exception and an `async` function
  that rejected became an unhandled rejection, both of which stop Node.js. Nobody can catch
  either, so they are now printed with `console.error`. The leading call and `flush()` still
  throw to their caller.

## [1.3.4] - 2026-12-04

### Fixed
- **An async `onRetry` / `onError` callback that rejected crashed the process.** `retry()` and
  `repeat()` log a callback that throws (`Error in retry callback` / `Error in repeat error
  handler`) and carry on, but a rejected promise from an `async` callback escaped as an
  unhandled rejection, which terminates Node.js. It is now logged the same way.
- **`delay.until()` / `delay.while()` with an `async` predicate that rejected crashed the
  process.** The call rejects with `INVALID_OPTIONS` as documented, but the predicate's own
  rejected promise was left unhandled. It is now ignored.

## [1.3.3] - 2026-12-04

### Fixed
- **`delay.idle({ timeout })` rejected at once for a timeout above 2^31 - 1 ms.** The timeout
  went straight to `setTimeout`, which fires delays above ~24.8 days (`Infinity` included) after
  ~1 ms, so `idle()` rejected with `TIMEOUT` before the browser ran the idle callback. Long
  timeouts are now chained like `delay(ms)`, and `timeout: Infinity` never times out.
- **`throttle()` and `debounce()` accepted a `NaN`, infinite or missing wait.** The wrapped
  function then never ran its trailing call (`debounce()` never ran at all) while a ~1 ms timer
  re-armed itself forever, printing `TimeoutNaNWarning` and keeping a Node.js process alive.
  A non-finite or non-number wait now throws a `DelayError` with code `INVALID_TIME`, like
  `delay(ms)`; a negative wait still means 0.
- **`delay.until()` / `delay.while()` misread an `async` predicate.** A returned promise is
  always truthy, so `delay.until(async () => …)` resolved at once whatever the condition was,
  and `delay.while(async () => …)` never resolved. A predicate that returns a promise now
  rejects with a `DelayError` of code `INVALID_OPTIONS`; synchronous predicates are unchanged.

## [1.3.2] - 2026-12-03

### Fixed
- **`throttle()` and `debounce()` left timers running after `cancel()`.** A call that arrived
  while the window's timer was late (still pending on a busy thread), a `debounce()` call that
  crossed `maxWait`, and `flush()` each scheduled a new timer or dropped the pending one without
  clearing it, so `cancel()` could no longer reach it. Every pending timer is now cleared before
  it is replaced or dropped.

## [1.3.1] - 2026-12-02

### Documentation
- README: the debounce example called `cancel()` and then `flush()` right after
  `debouncedSearch('query3')`, so `query3` never ran although the comment said it would. It now
  shows `flush()` running the pending call immediately and `cancel()` with nothing left to drop.
- `tests/readme/readme-examples.test.ts` runs every README example verbatim on a fake clock
  (hours, days and the 2030 date included) and checks the output the README shows; a drift
  guard fails when a README code block changes without the test.

## [1.3.0] - 2026-12-02

### Added
- **`delay.retry()` accepts an `AbortSignal`** (`{ signal }`), with the same behaviour as
  `delay(ms, { signal })`: an already-aborted signal rejects before the first attempt, and
  aborting during an attempt or during the wait between attempts rejects right away with a
  `DelayError` of code `CANCELLED` (the signal's `reason` is in `details.reason`). No further
  attempts run and no timers are left behind.

### Fixed
- **`delay.batch()` accepted options that broke it.** `maxBatchSize: 0` (or `NaN`) never
  resolved any delay and kept a timer running forever, a fractional `maxBatchSize` was silently
  truncated, and a negative, `NaN` or infinite `batchWindow` fired after ~1 ms. `maxBatchSize`
  must now be an integer of at least 1 and `batchWindow` a finite number of at least 0;
  otherwise `delay.batch()` throws a `DelayError` with code `INVALID_OPTIONS`.
- **`delay.retry()` with a `delay` function ignored invalid results.** A function returning
  `NaN` or a negative number retried immediately without any wait, and `Infinity` or a
  non-number failed with the unrelated `Delay must be a finite number` error. The retry now
  rejects with `Retry delay function returned an invalid delay for attempt N: …`
  (`INVALID_TIME`) or `… a negative delay …` (`NEGATIVE_DELAY`); `details` carries the
  attempt, the returned value and the last error.
- **`delay.batch()`: delays beyond `maxBatchSize` waited for the whole previous batch.**
  With `maxBatchSize: 1`, `add(1000)` followed by `add(10)` resolved the 10 ms delay
  after ~1 s, because the next batch only started once every delay of the current one
  had finished. Each batch's delays now run independently and the next batch starts
  one `batchWindow` later. `clear()` still rejects queued delays; delays that already
  started still resolve.
- **`delay.random()` resolved immediately for a negative duration.** `delay.random(-5000)`
  (and `addJitter(-5000, j)`) clamped the value to 0 instead of rejecting like
  `delay(-5000)`. A negative base now rejects (throws for `addJitter`) with
  `NEGATIVE_DELAY`, and a non-finite base with `INVALID_TIME`.

### Internal
- Removed source code that was never reachable through the package entry point
  (`createDriftCompensatedTimer`, `DelayScheduler`, `createIntervalDelay`, `RepeatManager`,
  `raceArray`, `createDelayedPromise`, `sequential`, `parallel`) and its tests. The public API
  is unchanged.

## [1.2.0] - 2026-12-02

### Changed
- The package is now `"type": "module"` and is built with tsup into a single bundled
  file per format: `dist/index.js` (ESM) with `dist/index.d.ts`, and `dist/index.cjs`
  (CommonJS) with `dist/index.d.cts`. `import` and `require` of `@oxog/delay` (and
  `@oxog/delay/package.json`) work as before and expose the same exports, names and
  default-export methods.
- `main` is now `./dist/index.cjs`, `module` `./dist/index.js` and `types`
  `./dist/index.d.cts`. The previous per-module files under `dist/esm/` and
  `dist/cjs/` are no longer shipped; they were never reachable through the
  `exports` map, so only tools that ignore `exports` and deep-import them are affected.
- `"sideEffects": false` is declared, so bundlers can drop unused exports.

### Internal
- Tests run on vitest 4 instead of jest; lint is ESLint 10 with typescript-eslint
  recommended-type-checked; tooling follows the shared @oxog standard
  (managed CI, Trusted Publishing release workflow, packed-archive checks with
  publint and Are The Types Wrong).
- The CommonJS examples were renamed to `.cjs` and load `dist/index.cjs`.

## [1.1.0] - 2026-11-30

This release also contains fixes from the source tree that were never published
after 1.0.3 (marked "unreleased since 1.0.3" below).

### Fixed
- **Delays longer than ~24.8 days no longer fire after 1 ms.** `setTimeout` caps at
  2^31-1 ms; `delay()`, `delay.days()`, `delay.until(date)`, `delay.race()`,
  `delay.timeout()` and `delay.repeat()` now chain timers for longer durations
  (previously `delay.days(30)` resolved almost immediately and `repeat()` with such an
  interval ran every millisecond).
- **Plugins work.** `delay.use(createLoggingPlugin())` and `createMetricsPlugin()`
  threw `TypeError: delay.bind is not a function`; plugin `init()` received an internal
  object instead of the `delay` function, so `delay.getMetrics`, `delay.debug` and the
  README custom-plugin example (`delayInstance.customMethod = ...`) never showed up on
  `delay`. A plugin whose `init()` throws is no longer left half-registered.
- **TypeScript ESM consumers can call the default export.** 1.0.3 shipped a single
  CommonJS-flavoured `.d.ts`, so with `moduleResolution: NodeNext`
  `import delay from '@oxog/delay'; delay(10)` failed with "This expression is not callable".
- `parseTimeString()` / `delay.for()` silently ignored text they did not understand
  (`'-5s'` → 5000, `'5s garbage'` → 5000, `'1.2.3s'` → 2300) and took quadratic time on
  long digit runs (a 40 000-character input took ~3.5 s). Input must now consist
  entirely of `<number><unit>` pairs separated by spaces or commas; parsing is linear.
- Promise-returning APIs (`delay()`, unit helpers, `for`, `until`, `cancellable`,
  `random`, `between`, `precise`, `race`, `timeout`, `nextFrame`, `waitForDOMReady`, …)
  now return a rejected promise for invalid input instead of throwing synchronously,
  so `.catch()` handlers see the error.
- A throwing `onProgress` callback now rejects the delay and clears its timers instead of
  throwing from inside a timer (uncaught exception) and leaking the progress interval.
- Zero-millisecond delays no longer leave an `abort` listener on the caller's signal.
- Cancellation always rejects with the same `DelayError` (`DELAY_CANCELLED`,
  "Delay was cancelled"); an already-aborted signal used to say "Delay was aborted".
  The signal's `reason` is available as `error.details.reason`.
- Calling `cancel()` on a `delay.cancellable()` that already completed no longer flips
  `isCancelled()` to `true`. Cancelling one that nobody awaits (the README example) no
  longer raises an unhandled promise rejection.
- `delay.precise()` validates its argument (negative / NaN resolved immediately).
- `delay.retry()` validates `attempts` (must be a positive integer or `Infinity`; `NaN`
  made zero calls and `2.5` rethrew the raw error), `delay` (finite), `backoffFactor`
  (> 0) and `maxDelay` (>= 0). `addJitter()` rejects a `NaN` jitter and
  `randomBetween()` rejects non-finite bounds.
- Debounce with `maxWait` computes the remaining wait from the last invocation
  (unreleased since 1.0.3).
- Parser and plugin-manager errors are `DelayError`s with codes (unreleased since 1.0.3).
- The ESM build is marked `"type": "module"` so it loads on Node.js versions without
  module-syntax detection (unreleased since 1.0.3).

### Added
- `unref` option for `delay()` (and everything taking `DelayOptions`), `delay.timeout()`
  and `delay.repeat()`: the pending timer no longer keeps a Node.js process alive.
- `delay.timeout(ms, error?, { signal, unref })`: abort the signal to clear the timer.
- Plugin `wrap(next)` hook to intercept `delay()`, the unit helpers, `for`, `random`
  and `between`; `delay.unuse(name)` to unregister a plugin (calls `destroy()`, and the
  built-in metrics/debug plugins remove what they added).
- Exported types `TimeoutOptions`, `DelayFunction`, `DelayMetrics`, `RepeatOptions`.

### Changed
- Packaging: separate type declarations for the ESM (`dist/esm/*.d.ts`) and CommonJS
  (`dist/cjs/*.d.ts`) builds behind `exports` conditions; `dist/types` is gone and
  source maps are no longer shipped. `./package.json` is exported.
- `engines.node` is now `>=18` (the tested range; `delay.cancellable()` already needed a
  global `AbortController`).
- `progressInterval` must be a positive finite number when `onProgress` is set.
- Metrics plugin: `averageDelay` is averaged over completed delays only.
- `throttle` README example corrected: calls inside the window are coalesced into one
  trailing call (default `trailing: true`), not ignored.
- Releases are published from GitHub Actions (`publish.yml`, manual dispatch, npm
  trusted publishing); local publish scripts were removed.

## [1.0.3] - 2025-07-20

### Fixed
- Added `publishConfig` to package.json to fix npm publish error for scoped packages
- Set package access to public to allow publishing without private package subscription

## [1.0.2] - 2025-07-20

### Changed
- Internal version bump (not published)

## [1.0.1] - 2025-07-20

### Fixed
- ESLint compatibility with TypeScript 5.8.3
- Fixed linting errors in core modules
- Improved type safety in plugin system
- Removed unnecessary type assertions
- Fixed promise handling in setTimeout callbacks

### Changed
- Updated TypeScript configuration for better compatibility
- Improved code quality based on ESLint recommendations
- Enhanced type definitions for better inference

### Technical Improvements
- Better memory management in test suite
- Optimized build process
- Reduced package size through better tree-shaking

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2025-07-19

### Added

#### Core Features
- Basic delay functionality with millisecond precision
- Time unit helpers: `ms()`, `seconds()`, `minutes()`, `hours()`, `days()`
- Human-friendly time string parsing (`'2s'`, `'5m 30s'`, `'1h 30m'`, etc.)
- Cancellable delays with `AbortController` support
- Conditional delays: `until()` and `while()` with predicate functions
- Date-based delays: wait until specific date or time string (`'14:30'`)

#### Advanced Features
- Retry mechanism with exponential and linear backoff strategies
- Repeating delays with pause/resume/stop controls
- Progress tracking with customizable callback intervals
- Randomization with jitter and random range delays
- High-precision timing with drift compensation
- Batch delay processing for performance optimization

#### Promise Utilities
- Promise racing with timeout support
- Minimum execution time enforcement
- Custom timeout promise creation
- Sequential and parallel execution helpers

#### Rate Limiting
- Throttle function implementation with leading/trailing edge control
- Debounce function implementation with maxWait support
- Configurable leading/trailing behavior for both

#### Browser Integration
- `requestAnimationFrame` wrapper (`nextFrame()`)
- `requestIdleCallback` wrapper (`idle()`)
- DOM ready state utilities
- Window load event utilities
- Visibility change detection
- Environment capability detection

#### Plugin System
- Extensible plugin architecture
- Built-in logging plugin for debugging
- Built-in metrics plugin for performance monitoring
- Built-in debug plugin for development
- Custom plugin creation support

#### Developer Experience
- 100% TypeScript coverage with strict typing
- Comprehensive error handling with specific error codes
- Dual format support (CommonJS and ESM)
- Zero runtime dependencies
- 100% test coverage with Jest
- Extensive JSDoc documentation
- Source maps and declaration maps

#### Error Handling
- Custom `DelayError` class with error codes
- Specific error types for different failure scenarios
- Detailed error context in `details` property
- Proper error message formatting

#### Performance Features
- Efficient timer management and cleanup
- Memory leak prevention
- Optimized batch processing
- Minimal memory footprint
- Browser and Node.js compatibility

### Technical Details

#### Supported Environments
- Node.js 14.0.0 and above
- Modern browsers with ES2020 support
- TypeScript 5.0+ for development

#### Bundle Information
- Zero runtime dependencies
- Dual package (ESM + CommonJS)
- Tree-shakeable exports
- Source maps included
- TypeScript declarations included

#### Testing
- 100% code coverage requirement
- Unit tests for all functions
- Integration tests for complex scenarios
- Performance benchmarks
- Browser compatibility tests
- Edge case validation

#### Documentation
- Comprehensive README with examples
- API reference documentation
- TypeScript type definitions
- Working examples for all features
- Performance guidelines
- Migration guides for future versions

### Breaking Changes
- None (initial release)

### Migration Guide
- None (initial release)

### Security
- No known security vulnerabilities
- Input validation for all public APIs
- Safe error handling without information leakage
- Proper cleanup of resources and timers

---

## Future Releases

### Planned Features for v1.1.0
- WebWorker support for background delays
- More sophisticated scheduling algorithms
- Additional built-in plugins
- Performance optimizations
- Extended browser API wrappers

### Planned Features for v1.2.0
- Cron-like scheduling syntax
- Timezone-aware delays
- Persistent delay storage
- Advanced retry strategies
- Real-time collaboration features

---

For detailed information about each release, please check the [GitHub releases page](https://github.com/ersinkoc/delay/releases).


