// Runs against the installed package archive (see scripts/check-package.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import delay, {
  delay as named,
  DelayError,
  DelayErrorCode,
  parseTimeString,
  createLoggingPlugin,
  createMetricsPlugin,
} from '@oxog/delay';

assert.equal(typeof delay, 'function');
assert.equal(named, delay);

// Basic delay + unit helpers + human-readable strings
const start = Date.now();
await delay(20);
assert.ok(Date.now() - start >= 15, 'delay(20) waited');
assert.equal(parseTimeString('1h 30m'), 5_400_000);
assert.throws(() => parseTimeString('-5s'), DelayError);

// Invalid input rejects (never throws synchronously)
const rejected = delay(-1);
assert.ok(rejected instanceof Promise);
await assert.rejects(
  rejected,
  (err) => err instanceof DelayError && err.code === DelayErrorCode.NEGATIVE_DELAY
);

// Cancellation rejects with a consistent DelayError
const controller = new AbortController();
const pending = delay(1000, { signal: controller.signal });
controller.abort();
await assert.rejects(
  pending,
  (err) => err instanceof DelayError && err.code === DelayErrorCode.CANCELLED
);

// Delays longer than 2^31-1 ms must not fire after ~1ms
const longController = new AbortController();
let fired = false;
const long = delay(2 ** 31, { signal: longController.signal }).then(
  () => {
    fired = true;
  },
  () => undefined
);
await delay(30);
assert.equal(fired, false, 'delay(2^31) fired early');
longController.abort();
await long;

// Timeout race
await assert.rejects(
  delay.race([new Promise(() => undefined)], 10),
  (err) => err.code === DelayErrorCode.TIMEOUT
);

// Plugins receive the callable instance and can wrap delays
const logs = [];
const originalLog = console.log;
console.log = (message) => {
  logs.push(message);
};
try {
  delay.use(createLoggingPlugin());
  await delay(1);
} finally {
  delay.unuse('logging');
  console.log = originalLog;
}
assert.ok(logs.includes('[delay] Starting delay of 1ms'), 'logging plugin logged');
delay.use(createMetricsPlugin());
await delay(1);
assert.equal(delay.getMetrics().totalDelays, 1);
delay.unuse('metrics');

// { unref: true } lets the process exit while a delay is pending
const child = spawnSync(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    "import delay from '@oxog/delay'; delay(60000, { unref: true }).then(() => console.log('fired'));",
  ],
  { encoding: 'utf8', timeout: 10_000 }
);
assert.equal(child.status, 0, `unref child exited with ${child.status} ${child.stderr}`);
assert.equal(child.stdout, '');

console.log('ESM smoke ok');
