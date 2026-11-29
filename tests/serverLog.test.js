import test from 'node:test';
import assert from 'node:assert/strict';
import { AuditLogEvent } from 'discord.js';
import { auditKind, formatAuditEntry, formatDelete, formatEdit, formatJoin, formatLeave, formatMessage, formatVoice, quote } from '../src/services/serverLog.js';
import { unverifiedFix } from '../src/services/verificationService.js';
import { detectJoinInvite, refreshInviteCache } from '../src/services/inviteRoleService.js';

const NOW = Date.UTC(2026, 10, 29);

test('join line names the invite, who made it and the use number', () => {
  const text = formatJoin({ userId: '1', username: 'sam', createdTimestamp: NOW - 2 * 86_400_000, memberCount: 11,
    invite: { code: 'abc', inviterId: '9', channelId: '5', uses: 4 } }, NOW);
  assert.match(text, /invite `abc` made by <@9> for <#5> · use #4/);
  assert.match(text, /2 days ⚠️ new account · member #11/);
});

test('join line says when the invite is unknown or the vanity link', () => {
  assert.match(formatJoin({ userId: '1', username: 's', createdTimestamp: 0, invite: null }, NOW), /invite not detected/);
  assert.match(formatJoin({ userId: '1', username: 's', createdTimestamp: 0, invite: { code: 'acres', vanity: true, uses: 3 } }, NOW), /vanity link `acres`/);
});

test('leave line lists time in server and roles', () => {
  const text = formatLeave({ userId: '1', username: 's', joinedTimestamp: NOW - 86_400_000, roleNames: ['Verified', 'Mint'] }, NOW);
  assert.match(text, /Was here 1 day · roles: Verified, Mint/);
});

test('audit entries go to the right log and show who changed what', () => {
  assert.equal(auditKind(AuditLogEvent.MemberBanAdd), 'members');
  assert.equal(auditKind(AuditLogEvent.MemberRoleUpdate), 'members');
  assert.equal(auditKind(AuditLogEvent.MessageDelete), 'messages');
  assert.equal(auditKind(AuditLogEvent.ChannelUpdate), 'server');
  const text = formatAuditEntry({ action: AuditLogEvent.ChannelUpdate, executorId: '7', targetType: 'Channel', targetId: '42',
    changes: [{ key: 'name', old: 'a', new: 'b' }], reason: 'tidy' });
  assert.match(text, /<@7> · \*\*Channel Update\*\* · <#42>/);
  assert.match(text, /`name: a → b`/);
  assert.match(text, /Reason: tidy/);
  const roles = formatAuditEntry({ action: AuditLogEvent.MemberRoleUpdate, executorId: '7', targetType: 'User', targetId: '8',
    changes: [{ key: '$add', new: [{ id: 'r', name: 'Verified' }] }] });
  assert.match(roles, /`\+ Verified`/);
});

test('message, edit and delete lines quote the text safely', () => {
  assert.equal(quote('a\nb'), '> a\n> b');
  assert.ok(!quote('```x```').includes('```'));
  assert.match(formatMessage({ channelId: '1', authorId: '2', authorName: 'sam', content: 'hi', attachments: [{ name: 'p.png', url: 'u' }], url: 'l' }), /> hi\n📎 p.png: u/);
  assert.match(formatEdit({ channelId: '1', authorId: '2', authorName: 's', before: 'old', after: 'new', url: 'l' }), /> old[\s\S]*> new/);
  assert.match(formatDelete({ channelId: '1', authorId: '2', authorName: 's', content: null, attachments: [] }), /content unknown/);
  assert.match(formatDelete({ channelId: '1', authorId: '2', authorName: 's', content: 'gone' }), /> gone/);
  assert.ok(formatMessage({ channelId: '1', authorId: '2', authorName: 's', content: 'x'.repeat(5000), url: 'l' }).length <= 1990);
});

test('voice changes', () => {
  assert.equal(formatVoice({ id: '1', channelId: null }, { id: '1', channelId: '5' }), '🔊 <@1> joined <#5>');
  assert.equal(formatVoice({ id: '1', channelId: '5' }, { id: '1', channelId: null }), '🔇 <@1> left <#5>');
  assert.match(formatVoice({ id: '1', channelId: '5' }, { id: '1', channelId: '6' }), /moved <#5> → <#6>/);
  assert.equal(formatVoice({ id: '1', channelId: '5', streaming: false }, { id: '1', channelId: '5', streaming: true }), '🎙️ <@1> started streaming in <#5>');
  assert.equal(formatVoice({ id: '1', channelId: '5' }, { id: '1', channelId: '5' }), null);
});

test('unverified role: everyone without the verified role carries it, nobody verified keeps it', () => {
  const s = { roleId: 'V', unverifiedRoleId: 'U' };
  assert.equal(unverifiedFix([], s), 'add');
  assert.equal(unverifiedFix(['V', 'U'], s), 'remove');
  assert.equal(unverifiedFix(['V'], s), null);
  assert.equal(unverifiedFix(['U'], s), null);
  assert.equal(unverifiedFix([], { roleId: 'V' }), null);
});

test('detectJoinInvite finds the invite whose use count went up, with its creator', async () => {
  let call = 0;
  const seq = [[{ code: 'a', uses: 1, inviterId: '9' }, { code: 'b', uses: 0 }], [{ code: 'a', uses: 1, inviterId: '9' }, { code: 'b', uses: 1, inviterId: '8', channelId: '5' }]];
  const guild = { id: 'gdetect', invites: { fetch: async () => new Map(seq[Math.min(call++, 1)].map((i) => [i.code, i])) } };
  await refreshInviteCache(guild);
  const found = await detectJoinInvite({ id: 'u', guild });
  assert.deepEqual(found, { code: 'b', inviterId: '8', uses: 1, channelId: '5', vanity: false });
});
