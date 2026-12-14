import test from 'node:test';
import assert from 'node:assert/strict';
import { pickMessages, gainedRole } from '../src/services/newcomerCleanup.js';

const now = Date.UTC(2026, 11, 14);
const day = 24 * 60 * 60 * 1000;
const msg = (id, authorId, ageDays, mentionIds = []) => ({ id, authorId, mentionIds, createdTimestamp: now - ageDays * day });

test('picks their own messages and bot messages that mention them, nothing else', () => {
  const r = pickMessages([
    msg('1', 'u1', 0), msg('2', 'u2', 0), msg('3', 'bot', 0, ['u1']), msg('4', 'bot', 0, ['u2']), msg('5', 'u2', 0, ['u1']),
  ], 'u1', 'bot', now);
  assert.deepEqual(r, { bulk: ['1', '3'], single: [] });
});

test('messages older than 14 days are deleted one by one', () => {
  const r = pickMessages([msg('1', 'u1', 1), msg('2', 'u1', 20)], 'u1', 'bot', now);
  assert.deepEqual(r, { bulk: ['1'], single: ['2'] });
});

const m = (ids, partial = false) => ({ partial, roles: { cache: new Set(ids) } });
test('only fires when the member role is newly added', () => {
  assert.equal(gainedRole(m([]), m(['R']), 'R'), true);
  assert.equal(gainedRole(m(['R']), m(['R']), 'R'), false);
  assert.equal(gainedRole(m([]), m([]), 'R'), false);
  assert.equal(gainedRole(m([], true), m(['R']), 'R'), true);
  assert.equal(gainedRole(m([]), m(['R']), null), false);
});
