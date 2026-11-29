// Server log: every join (with the invite used), leave, message, edit, delete, reaction, voice move and every
// change Discord records in the audit log (who changed what) is posted to staff log channels.
// Every message is also kept in the message_log table so deleted messages can still be shown.
// module_settings, module 'serverlog': { channels: { joins, messages, members, server, voice } }
import { AuditLogEvent } from 'discord.js';

export const MODULE = 'serverlog';
export const KINDS = ['joins', 'messages', 'members', 'server', 'voice'];
const DAY_MS = 86_400_000;
const CACHE_MS = 30_000;

// ---------- pure helpers (tested) ----------

export function clip(text, max = 900) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Quote user text so it can't break the log layout (code fences, mass pings are blocked separately). */
export function quote(text, max = 900) {
  const value = clip(text, max).replace(/```/g, 'ˋˋˋ');
  return value ? value.split('\n').map((line) => `> ${line}`).join('\n') : '> *(no text)*';
}

export function days(fromMs, now = Date.now()) {
  const d = Math.floor((now - Number(fromMs || now)) / DAY_MS);
  return `${d} day${d === 1 ? '' : 's'}`;
}

const MEMBER_ACTIONS = new Set([
  'MemberKick', 'MemberPrune', 'MemberBanAdd', 'MemberBanRemove', 'MemberUpdate', 'MemberRoleUpdate',
  'MemberMove', 'MemberDisconnect', 'BotAdd',
]);
const MESSAGE_ACTIONS = new Set(['MessageDelete', 'MessageBulkDelete', 'MessagePin', 'MessageUnpin']);

export function auditName(action) {
  return AuditLogEvent[action] || `Action${action}`;
}

/** Which log channel an audit-log entry belongs in. */
export function auditKind(action) {
  const name = auditName(action);
  if (MEMBER_ACTIONS.has(name)) return 'members';
  if (MESSAGE_ACTIONS.has(name)) return 'messages';
  return 'server';
}

export function mentionTarget(targetType, targetId, target) {
  if (!targetId) return target?.name ? `**${target.name}**` : '';
  switch (targetType) {
    case 'User': return `<@${targetId}>`;
    case 'Channel': case 'Thread': return `<#${targetId}>`;
    case 'Role': return `<@&${targetId}>`;
    case 'Guild': return '**the server**';
    case 'Invite': return `invite \`${target?.code || targetId}\``;
    default: return target?.name ? `**${target.name}** (${targetType})` : `${targetType || 'item'} ${targetId}`;
  }
}

function showValue(value) {
  if (value === undefined || value === null || value === '') return '∅';
  if (Array.isArray(value)) return value.map((item) => (item?.name ? item.name : showValue(item))).join(', ') || '∅';
  if (typeof value === 'object') return clip(JSON.stringify(value), 120);
  return clip(String(value), 120);
}

export function changeLine(change) {
  if (change.key === '$add') return `+ ${showValue(change.new)}`;
  if (change.key === '$remove') return `− ${showValue(change.new)}`;
  return `${change.key}: ${showValue(change.old)} → ${showValue(change.new)}`;
}

/** One audit-log entry as log text. entry: { action, executorId, targetType, targetId, target, changes, reason, extra } */
export function formatAuditEntry(entry) {
  const name = auditName(entry.action).replace(/([a-z])([A-Z])/g, '$1 $2');
  const who = entry.executorId ? `<@${entry.executorId}>` : 'Someone';
  const target = mentionTarget(entry.targetType, entry.targetId, entry.target);
  const lines = [`🛠️ ${who} · **${name}**${target ? ` · ${target}` : ''}`];
  if (entry.extra?.channel?.id) lines.push(`in <#${entry.extra.channel.id}>`);
  if (entry.extra?.count) lines.push(`count: ${entry.extra.count}`);
  for (const change of (entry.changes || []).slice(0, 12)) lines.push(`\`${clip(changeLine(change), 200)}\``);
  if (entry.reason) lines.push(`Reason: ${clip(entry.reason, 300)}`);
  return clip(lines.join('\n'), 1900);
}

export function formatJoin({ userId, username, createdTimestamp, memberCount, invite }, now = Date.now()) {
  const young = now - Number(createdTimestamp || now) < 7 * DAY_MS;
  let via = '❔ invite not detected (Server Discovery, a server template, or two joins at the same moment)';
  if (invite?.vanity) via = `🔗 vanity link \`${invite.code}\` (${invite.uses ?? '?'} uses)`;
  else if (invite?.code) {
    via = `🔗 invite \`${invite.code}\`${invite.inviterId ? ` made by <@${invite.inviterId}>` : ''}`
      + `${invite.channelId ? ` for <#${invite.channelId}>` : ''}${invite.uses != null ? ` · use #${invite.uses}` : ''}`;
  }
  return [
    `📥 <@${userId}> **${username}** joined · \`${userId}\``,
    `Account age ${days(createdTimestamp, now)}${young ? ' ⚠️ new account' : ''} · member #${memberCount ?? '?'}`,
    via,
  ].join('\n');
}

export function formatLeave({ userId, username, joinedTimestamp, roleNames }, now = Date.now()) {
  return [
    `📤 <@${userId}> **${username}** left · \`${userId}\``,
    `${joinedTimestamp ? `Was here ${days(joinedTimestamp, now)}` : 'Join date unknown'}${roleNames?.length ? ` · roles: ${clip(roleNames.join(', '), 600)}` : ''}`,
  ].join('\n');
}

export function attachmentLines(attachments) {
  return (attachments || []).map((a) => `📎 ${a.name || 'file'}: ${a.url}`);
}

export function formatMessage({ channelId, authorId, authorName, content, attachments, url, bot }) {
  return clip([
    `💬 <@${authorId}> **${authorName}**${bot ? ' [bot]' : ''} in <#${channelId}> · [jump](${url})`,
    content ? quote(content, 1500) : null,
    ...attachmentLines(attachments),
  ].filter(Boolean).join('\n'), 1990);
}

export function formatEdit({ channelId, authorId, authorName, before, after, url }) {
  return clip([
    `✏️ <@${authorId}> **${authorName}** edited a message in <#${channelId}> · [jump](${url})`,
    '**Before**', quote(before ?? '*(not in the archive)*', 850),
    '**After**', quote(after, 850),
  ].join('\n'), 1990);
}

export function formatDelete({ channelId, authorId, authorName, content, attachments, createdAt }) {
  return clip([
    `🗑️ Message${authorId ? ` by <@${authorId}> **${authorName || ''}**` : ''} deleted in <#${channelId}>${createdAt ? ` (sent <t:${Math.floor(new Date(createdAt).getTime() / 1000)}:f>)` : ''}`,
    content != null || attachments?.length ? quote(content ?? '', 1500) : '> *(content unknown: sent before logging started)*',
    ...attachmentLines(attachments),
  ].join('\n'), 1990);
}

/** Voice change as text, or null when nothing worth logging changed. */
export function formatVoice(before, after) {
  const who = `<@${after.id || before.id}>`;
  if (!before.channelId && after.channelId) return `🔊 ${who} joined <#${after.channelId}>`;
  if (before.channelId && !after.channelId) return `🔇 ${who} left <#${before.channelId}>`;
  if (before.channelId !== after.channelId) return `🔀 ${who} moved <#${before.channelId}> → <#${after.channelId}>`;
  const flags = [
    ['streaming', 'started streaming', 'stopped streaming'],
    ['selfVideo', 'turned camera on', 'turned camera off'],
    ['selfMute', 'muted', 'unmuted'],
    ['selfDeaf', 'deafened', 'undeafened'],
    ['serverMute', 'was server-muted', 'was server-unmuted'],
    ['serverDeaf', 'was server-deafened', 'was server-undeafened'],
  ];
  const changes = flags.filter(([key]) => Boolean(before[key]) !== Boolean(after[key])).map(([key, on, off]) => (after[key] ? on : off));
  return changes.length ? `🎙️ ${who} ${changes.join(', ')} in <#${after.channelId}>` : null;
}

// ---------- settings ----------

const settingsCache = new Map(); // guildId -> { at, value }

export async function loadServerLog(db, guildId) {
  const hit = settingsCache.get(guildId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const result = await db.query(
    'SELECT config FROM module_settings WHERE guild_id = $1 AND module_name = $2 AND enabled = TRUE',
    [guildId, MODULE],
  );
  const channels = result.rows[0]?.config?.channels;
  const value = channels && typeof channels === 'object' ? channels : null;
  settingsCache.set(guildId, { at: Date.now(), value });
  return value;
}

export function clearServerLogCache() { settingsCache.clear(); }

function isLogChannel(channels, channelId, parentId) {
  const ids = new Set(Object.values(channels || {}));
  return ids.has(channelId) || (parentId && ids.has(parentId));
}

async function post(guild, channels, kind, content) {
  const channelId = channels?.[kind];
  if (!channelId || !content) return;
  const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.()) return;
  await channel.send({ content, allowedMentions: { parse: [] }, flags: 4 /* SuppressEmbeds */ }).catch((error) => {
    console.error('[serverlog] post failed', kind, error?.message || error);
  });
}

// ---------- message archive ----------

function attachmentsOf(message) {
  return [...(message.attachments?.values?.() || [])].map((a) => ({ name: a.name, url: a.url }));
}

async function archive(db, message) {
  await db.query(
    `
    INSERT INTO message_log (message_id, guild_id, channel_id, author_id, author_name, content, attachments, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (message_id) DO NOTHING;
    `,
    [message.id, message.guild.id, message.channelId, message.author?.id, message.author?.username,
      message.content ?? '', JSON.stringify(attachmentsOf(message)), new Date(message.createdTimestamp || Date.now())],
  );
}

async function archived(db, messageId) {
  const result = await db.query('SELECT * FROM message_log WHERE message_id = $1', [messageId]);
  return result.rows[0] || null;
}

// ---------- event handlers ----------

export async function logJoin(context, member, invite) {
  const channels = await loadServerLog(context.db, member.guild.id);
  await context.audit?.record?.({
    guildId: member.guild.id, targetId: member.id, action: 'member.joined', source: 'discord',
    details: { invite: invite?.code || null, inviterId: invite?.inviterId || null, vanity: Boolean(invite?.vanity), accountCreated: member.user.createdTimestamp },
  });
  if (!channels) return;
  await post(member.guild, channels, 'joins', formatJoin({
    userId: member.id, username: member.user.username, createdTimestamp: member.user.createdTimestamp,
    memberCount: member.guild.memberCount, invite,
  }));
}

export async function logLeave(context, member) {
  await context.audit?.record?.({ guildId: member.guild.id, targetId: member.id, action: 'member.left', source: 'discord' });
  const channels = await loadServerLog(context.db, member.guild.id);
  if (!channels) return;
  const roleNames = [...(member.roles?.cache?.values?.() || [])].filter((r) => r.id !== member.guild.id).map((r) => r.name);
  await post(member.guild, channels, 'joins', formatLeave({
    userId: member.id, username: member.user?.username || member.id, joinedTimestamp: member.joinedTimestamp, roleNames,
  }));
}

export async function logMessage(context, message) {
  if (!message.guild || message.system) return;
  const channels = await loadServerLog(context.db, message.guild.id);
  if (!channels || isLogChannel(channels, message.channelId, message.channel?.parentId)) return;
  await archive(context.db, message).catch((error) => console.error('[serverlog] archive failed', error?.message || error));
  await post(message.guild, channels, 'messages', formatMessage({
    channelId: message.channelId, authorId: message.author?.id, authorName: message.author?.username,
    content: message.content, attachments: attachmentsOf(message), url: message.url, bot: message.author?.bot,
  }));
}

export async function logEdit(context, oldMessage, newMessage) {
  if (!newMessage.guild) return;
  const channels = await loadServerLog(context.db, newMessage.guild.id);
  if (!channels || isLogChannel(channels, newMessage.channelId, newMessage.channel?.parentId)) return;
  const message = newMessage.partial ? await newMessage.fetch().catch(() => null) : newMessage;
  if (!message) return;
  const stored = await archived(context.db, message.id).catch(() => null);
  const before = oldMessage?.partial ? stored?.content : (oldMessage?.content ?? stored?.content);
  if (before === message.content) return; // embed unfurl, pin, etc.
  await context.db.query(
    'UPDATE message_log SET content = $2, edited_at = NOW(), edits = edits || $3::jsonb WHERE message_id = $1',
    [message.id, message.content ?? '', JSON.stringify([{ at: new Date().toISOString(), before: before ?? null }])],
  ).catch(() => null);
  await post(message.guild, channels, 'messages', formatEdit({
    channelId: message.channelId, authorId: message.author?.id, authorName: message.author?.username,
    before, after: message.content, url: message.url,
  }));
}

export async function logDelete(context, message) {
  if (!message.guild) return;
  const channels = await loadServerLog(context.db, message.guild.id);
  if (!channels || isLogChannel(channels, message.channelId, message.channel?.parentId)) return;
  const stored = await archived(context.db, message.id).catch(() => null);
  await context.db.query('UPDATE message_log SET deleted_at = NOW() WHERE message_id = $1', [message.id]).catch(() => null);
  await post(message.guild, channels, 'messages', formatDelete({
    channelId: message.channelId,
    authorId: message.author?.id || stored?.author_id,
    authorName: message.author?.username || stored?.author_name,
    content: message.partial ? stored?.content : (message.content ?? stored?.content),
    attachments: message.partial ? stored?.attachments : attachmentsOf(message),
    createdAt: stored?.created_at || (message.createdTimestamp ? new Date(message.createdTimestamp) : null),
  }));
}

export async function logBulkDelete(context, messages, channel) {
  const guild = channel?.guild;
  if (!guild) return;
  const channels = await loadServerLog(context.db, guild.id);
  if (!channels || isLogChannel(channels, channel.id, channel.parentId)) return;
  await post(guild, channels, 'messages', `🧹 **${messages.size}** messages bulk-deleted in <#${channel.id}>. Each one follows.`);
  for (const message of [...messages.values()].reverse()) await logDelete(context, message);
}

export async function logReaction(context, reaction, user, added) {
  const message = reaction.message;
  if (!message?.guild || user?.bot) return;
  const channels = await loadServerLog(context.db, message.guild.id);
  if (!channels || isLogChannel(channels, message.channelId, message.channel?.parentId)) return;
  const emoji = reaction.emoji?.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji?.name;
  await post(message.guild, channels, 'messages',
    `${added ? '➕' : '➖'} <@${user.id}> ${added ? 'reacted' : 'removed reaction'} ${emoji} in <#${message.channelId}> · [jump](${message.url})`);
}

export async function logVoice(context, before, after) {
  const guild = after.guild || before.guild;
  if (!guild) return;
  const channels = await loadServerLog(context.db, guild.id);
  if (!channels) return;
  await post(guild, channels, 'voice', formatVoice(before, after));
}

export async function logAuditEntry(context, entry, guild) {
  const channels = await loadServerLog(context.db, guild.id);
  if (!channels) return;
  await post(guild, channels, auditKind(entry.action), formatAuditEntry(entry));
}

export async function logMemberUpdate(context, before, after) {
  const channels = await loadServerLog(context.db, after.guild.id);
  if (!channels) return;
  const lines = [];
  if (!before.premiumSince && after.premiumSince) lines.push(`💎 <@${after.id}> boosted the server`);
  if (before.premiumSince && !after.premiumSince) lines.push(`💎 <@${after.id}> stopped boosting`);
  if (before.avatar !== after.avatar && !before.partial) lines.push(`🖼️ <@${after.id}> changed their server avatar`);
  if (before.pending && !after.pending) lines.push(`📋 <@${after.id}> finished the join steps (rules / onboarding)`);
  for (const line of lines) await post(after.guild, channels, 'members', line);
}

export async function logUserUpdate(context, client, before, after) {
  const changes = [];
  if (before.username !== after.username) changes.push(`username ${before.username} → ${after.username}`);
  if (before.globalName !== after.globalName) changes.push(`display name ${before.globalName ?? '∅'} → ${after.globalName ?? '∅'}`);
  if (before.avatar !== after.avatar) changes.push('changed avatar');
  if (!changes.length || before.partial) return;
  for (const guild of client.guilds.cache.values()) {
    if (!guild.members.cache.has(after.id)) continue;
    const channels = await loadServerLog(context.db, guild.id);
    if (channels) await post(guild, channels, 'members', `👤 <@${after.id}> ${changes.join(' · ')}`);
  }
}
