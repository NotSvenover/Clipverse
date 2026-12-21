const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {clearWork, importError, ffmpegFailure} = require('../lib/task-recovery');
const root = path.resolve('test-output');
const locked = Object.assign(Error('locked'), {code:'EBUSY'});

test('Import retries a transient directory lock', async () => {
  let calls = 0;
  const dir = path.join(root, 'import-' + require('node:crypto').randomUUID());
  assert.equal(await clearWork(root, dir, async () => { if (!calls++) throw locked; }), true);
  assert.equal(calls, 2);
});

test('Persistent lock reports cleanup separately and does not invalidate the export', async () => {
  let calls = 0, warnings = 0;
  const remove = async () => { calls++; throw locked; };
  assert.equal(await clearWork(root, path.join(root, 'render-a24E3b'), remove, () => warnings++), false);
  assert.equal(calls, 4);
  assert.equal(warnings, 1);
});

test('Never clean parent, uploads, purge or an unrelated project', async () => {
  for (const dir of ['.', 'uploads', 'purge-abcdef', '../render-abcdef', 'import-other']) {
    await assert.rejects(clearWork(root, path.join(root, dir), assert.fail), /Ongeldige/);
  }
});

test('Verification and encoder failures are distinct from size limits', () => {
  const e = importError(Error("Sign in to confirm you’re not a bot. Use --cookies"));
  assert.equal(e.code, 'YOUTUBE_VERIFICATION');
  assert.doesNotMatch(e.message, /cookies/);
  assert.equal(importError(locked), locked);
  assert.doesNotMatch(ffmpegFailure(3221226091, '', 0, 256).message, /limiet/);
  assert.match(ffmpegFailure(null, 'partial output', 257, 256).message, /limiet/);
});
