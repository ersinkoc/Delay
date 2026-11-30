/**
 * Returns what `fn` throws or rejects with, and fails the test if it does
 * neither. Replaces `try { fn() } catch (error) { expect(...) }` blocks, whose
 * assertions silently never run when nothing is thrown.
 */
export async function getError(fn: () => unknown): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to throw or reject, but it completed');
}
