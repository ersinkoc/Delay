// Runs against the installed package archive (see scripts/check-package.mjs).
const assert = require('node:assert/strict');
const lib = require('@oxog/delay');

assert.equal(typeof lib.default, 'function');
assert.equal(lib.delay, lib.default);
assert.equal(require('@oxog/delay/package.json').name, '@oxog/delay');

(async () => {
  const { delay, DelayError, DelayErrorCode } = lib;
  await delay(5);
  await delay.for('10ms');
  await assert.rejects(
    delay.for('5s garbage'),
    (err) => err instanceof DelayError && err.code === DelayErrorCode.INVALID_TIME_STRING
  );

  const cancellable = delay.cancellable(1000);
  cancellable.cancel();
  await assert.rejects(cancellable, (err) => err.code === DelayErrorCode.CANCELLED);
  assert.equal(cancellable.isCancelled(), true);

  let calls = 0;
  const result = await delay.retry(
    () => {
      calls++;
      if (calls < 3) throw new Error('flaky');
      return 'ok';
    },
    { attempts: 3, delay: 1 }
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);

  console.log('CJS smoke ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
