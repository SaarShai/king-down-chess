import { AsyncLocalStorage } from 'node:async_hooks';
import { aroundEach, type ExpectStatic, type TestContext } from 'vitest';

// Browser helpers often outlive a concurrent sibling. Bind each poll to its own test.
export function scopedPoll(): ExpectStatic['poll'] {
  const task = new AsyncLocalStorage<TestContext>();
  aroundEach((run, context) => task.run(context, run));
  return (read, options) => task.getStore()!.expect.poll(read, options);
}
