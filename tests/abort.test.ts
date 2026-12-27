import assert from 'node:assert/strict';
import { test } from 'node:test';

import { abortable, withDeadline } from '../src/lib/abort.ts';

const never = new Promise<never>(() => {});

test('stopping ends the wait right away, even if the work never answers', async () => {
  const ctrl = new AbortController();
  const waiting = abortable(never, ctrl.signal);
  ctrl.abort();
  await assert.rejects(waiting, /Cancelled/);
  await assert.rejects(abortable(never, ctrl.signal), /Cancelled/, 'already stopped');
});

test('without a stop the result (or error) comes through', async () => {
  const { signal } = new AbortController();
  assert.equal(await abortable(Promise.resolve(5), signal), 5);
  await assert.rejects(abortable(Promise.reject(new Error('boom')), signal), /boom/);
});

test('the deadline covers the whole work, not only its first step', async () => {
  // Like a page whose headers arrive but whose body never does.
  const slowBody = withDeadline(20, async (signal) => {
    await Promise.resolve('headers');
    return new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  await assert.rejects(slowBody, /timed out/);
  // And work that ignores the signal.
  await assert.rejects(withDeadline(20, () => never), /timed out/);
  assert.equal(await withDeadline(1000, async () => 'ok'), 'ok');
});
