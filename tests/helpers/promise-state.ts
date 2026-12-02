/**
 * Reports whether a promise has settled, flushing microtasks only (works with
 * fake timers, unlike helpers that wait on setImmediate/setTimeout).
 */
export async function promiseState(
  promise: Promise<unknown>
): Promise<'pending' | 'resolved' | 'rejected'> {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  promise.then(
    () => {
      state = 'resolved';
    },
    () => {
      state = 'rejected';
    }
  );
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
  return state;
}
