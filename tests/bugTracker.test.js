import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bugPost, detectPlatform, fixLineFor, fixPost, isForward, messageText, parseBugRefs,
  releaseVersion, sanitize, statusFromBacklogTags, tagIds,
} from '../src/services/bugTracker.js';
import { FEEDBACK_KINDS, findKind, storyPost } from '../src/services/ticketForms.js';

const bugTags = ['Open', 'Investigating', 'Confirmed', 'In sprint', 'Fixed', 'Discord Activity', 'Android & Web'].map((name, i) => ({ id: `b${i}`, name }));
const fixTags = ['Discord Activity', 'Android & Web', 'Sprint 2', 'Sprint 3', 'Hotfix'].map((name, i) => ({ id: `f${i}`, name }));

test('BUG references are found in any common spelling, once each', () => {
  assert.deepEqual(parseBugRefs('Fixes BUG-12 and bug 3, also BUG#12 (BUG-7)'), [12, 3, 7]);
  assert.deepEqual(parseBugRefs('DEBUG-5 and BUGS-2 are not refs'), []);
});

test('platform comes from what the player typed', () => {
  assert.equal(detectPlatform('Android phone'), 'Android & Web');
  assert.equal(detectPlatform('in chrome'), 'Android & Web');
  assert.equal(detectPlatform('Discord on PC'), 'Discord Activity');
  assert.equal(detectPlatform(''), null);
});

test('player text loses links and pings before going public', () => {
  const out = sanitize('see https://evil.example/x and discord.gg/abc <@123> @everyone');
  assert.ok(!out.includes('evil.example') && !out.includes('discord.gg/abc') && !out.includes('<@123>'));
  assert.ok(!/@everyone/.test(out.replace('​', 'X')) || out.includes('@​everyone'));
});

test('version comes from the release thread name or title', () => {
  assert.equal(releaseVersion('Discord Activity 0.13.1 · 27 Nov 2026'), '0.13.1');
  assert.equal(releaseVersion('no version', '🚀 Discord Activity 0.4.0'), '0.4.0');
});

test('the fix line is the release field that names the bug, without the reference', () => {
  const message = { content: '', embeds: [{ title: 'x', fields: [
    { name: '🐕 Dogs', value: 'Dogs no longer wander through crops. (Fixes BUG-4)' },
    { name: '🌳 Trees', value: 'Trees drawn whole again.' },
  ] }] };
  assert.equal(fixLineFor(message, 4), 'Dogs no longer wander through crops.');
  assert.equal(fixLineFor(message, 9), null);
  assert.match(messageText(message), /BUG-4/);
});

test('status only moves forward; backlog tags map to statuses', () => {
  assert.ok(isForward('open', 'confirmed'));
  assert.ok(!isForward('fixed', 'in_sprint'));
  assert.ok(!isForward('confirmed', 'open'));
  assert.equal(statusFromBacklogTags(['Bug', 'In sprint']), 'in_sprint');
  assert.equal(statusFromBacklogTags(['Bug', 'Done', 'In sprint']), 'fixed');
  assert.equal(statusFromBacklogTags(['Bug', 'New']), null);
});

test('bug post: BUG-n name, status + platform tags, no pings', () => {
  const post = bugPost({ id: 5, title: 'Crops vanish <@1>', details: 'After sleeping', platform: 'Android & Web', status: 'open' }, bugTags);
  assert.match(post.name, /^BUG-5 · Crops vanish @someone/);
  assert.deepEqual(post.appliedTags, ['b0', 'b6']);
  const fixed = bugPost({ id: 5, title: 't', details: 'd', status: 'fixed', fixed_version: '0.14.0', release_thread_id: '77', fix_thread_id: '88' }, bugTags);
  assert.deepEqual(fixed.appliedTags, ['b4']);
  assert.ok(fixed.embed.fields.some((f) => f.value.includes('<#77>')));
  assert.deepEqual(tagIds(bugTags, ['Nope', 'Fixed']), ['b4']);
});

test('fix post links back to the bug and the release, with platform and hotfix tags', () => {
  const post = fixPost({ id: 3, title: 'Legs', details: 'Legs did not move', thread_id: '55', platform: null },
    { version: '0.13.1', releaseThreadId: '66', fixLine: 'Legs move now.', releaseTagNames: ['Discord Activity', 'Hotfix'] }, fixTags);
  assert.deepEqual(post.appliedTags, ['f0', 'f4']);
  const text = JSON.stringify(post.embed);
  assert.ok(text.includes('BUG-3 · <#55>') && text.includes('0.13.1 · <#66>') && text.includes('Legs move now.'));
});

test('the Bug form files a backlog story tagged Bug and is marked public', () => {
  const kind = findKind({ questions: FEEDBACK_KINDS }, 'bug');
  assert.ok(kind.publicBug && kind.fields.length <= 5);
  const tags = [{ id: 't1', name: 'Bug' }, { id: 't2', name: 'New' }, { id: 't3', name: 'P3 Normal' }];
  const story = storyPost(kind, { subject: 'Crash', details: 'd', where: 'Android' }, { ticketId: 9, reporter: '1', channelId: '2' }, tags);
  assert.deepEqual(story.appliedTags, ['t1', 't2', 't3']);
  assert.match(story.fields[0].value, /ran into a problem: Crash/);
  assert.ok(story.fields.some((f) => f.name === 'Where' && f.value === 'Android'));
});
