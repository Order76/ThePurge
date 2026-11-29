// Public bug tracker, fully automatic (no staff steps):
//  1. A player files a Bug from the feedback panel -> a public post BUG-<n> in the bugs forum, tagged Open.
//  2. Other players reply "seen it too" -> after `confirmAfter` different players it is tagged Confirmed.
//  3. The matching backlog story changes tag (In sprint / Done / Won't do) -> the bug post follows.
//  4. A release-notes post that mentions BUG-<n> -> the bug is tagged Fixed with the version, a linked post goes
//     into the fixes forum, and the reporter is told in their ticket channel.
// Config: module_settings row 'bugs', config { bugForumId, fixForumId, releaseForumId, backlogForumId, confirmAfter }.
import { EmbedBuilder } from 'discord.js';

export const STATUS_TAGS = {
  open: 'Open',
  investigating: 'Investigating',
  confirmed: 'Confirmed',
  in_sprint: 'In sprint',
  fixed: 'Fixed',
  wont_fix: null,
};
const STATUS_RANK = { open: 0, investigating: 1, confirmed: 2, in_sprint: 3, fixed: 4, wont_fix: 4 };
const PLATFORM_TAGS = ['Discord Activity', 'Android & Web'];
const COLORS = { open: 0xe53935, investigating: 0xfb8c00, confirmed: 0xf4511e, in_sprint: 0x1e88e5, fixed: 0x43a047, wont_fix: 0x757575 };
const STATUS_LABEL = {
  open: '🔴 Open',
  investigating: '🔍 Investigating',
  confirmed: '🟠 Confirmed',
  in_sprint: '🏃 In sprint',
  fixed: '✅ Fixed',
  wont_fix: '⚪ Not planned',
};

// ---------- pure helpers (unit tested) ----------

export function bugRef(id) { return `BUG-${id}`; }

/** BUG-<n> numbers mentioned in a block of text, unique, in order. */
export function parseBugRefs(text) {
  const seen = new Set();
  for (const match of String(text || '').matchAll(/\bBUG[-\s#]?(\d{1,6})\b/gi)) seen.add(Number(match[1]));
  return [...seen];
}

/** "Discord Activity" or "Android & Web" from what the player typed, else null. */
export function detectPlatform(text) {
  const t = String(text || '').toLowerCase();
  if (/android|phone|apk|web|browser|chrome|safari|firefox|site|emeraldacres\.xyz/.test(t)) return 'Android & Web';
  if (/discord|activity|desktop app/.test(t)) return 'Discord Activity';
  return null;
}

/** Removes links and pings from player text before it goes public. */
export function sanitize(text, max = 1000) {
  const clean = String(text || '')
    .replace(/https?:\/\/\S+/gi, '[link removed]')
    .replace(/discord(?:\.gg|app\.com\/invite|\.com\/invite)\/\S+/gi, '[link removed]')
    .replace(/<@[!&]?\d+>/g, '@someone')
    .replace(/@(everyone|here)/gi, '@​$1')
    .trim();
  return clip(clean || '-', max);
}

/** Version from a release thread name or embed title, e.g. "Discord Activity 0.13.1 · 27 Nov" -> "0.13.1". */
export function releaseVersion(...texts) {
  for (const text of texts) {
    const match = String(text || '').match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
    if (match) return match[1];
  }
  return null;
}

/** All readable text of a message: content plus every embed title, description and field. */
export function messageText(message) {
  const parts = [message?.content || ''];
  for (const embed of message?.embeds || []) {
    parts.push(embed.title || '', embed.description || '');
    for (const field of embed.fields || []) parts.push(field.name || '', field.value || '');
  }
  return parts.join('\n');
}

/** The release field that mentions this bug (what changed), with the BUG reference itself removed. */
export function fixLineFor(message, id) {
  const re = new RegExp(`\\bBUG[-\\s#]?${id}\\b`, 'i');
  for (const embed of message?.embeds || []) {
    for (const field of embed.fields || []) {
      if (re.test(field.value || '') || re.test(field.name || '')) {
        const value = String(field.value || '').split('\n').filter((line) => re.test(line)).join('\n') || field.value;
        return tidyRef(re.test(field.value || '') ? value : field.value);
      }
    }
  }
  const line = String(message?.content || '').split('\n').find((l) => re.test(l));
  return line ? tidyRef(line) : null;
}

function tidyRef(text) {
  return clip(String(text || '')
    .replace(/\(?\s*(fixes|fixed|closes)?\s*:?\s*\bBUG[-\s#]?\d+(\s*,\s*BUG[-\s#]?\d+)*\s*\)?/gi, '')
    .replace(/^[\s•\-–—:]+/, '')
    .trim(), 1024) || null;
}

/** Status a backlog story's tags imply, or null when they say nothing new. */
export function statusFromBacklogTags(tagNames) {
  const names = new Set(tagNames);
  if (names.has('Done')) return 'fixed';
  if (names.has("Won't do")) return 'wont_fix';
  if (names.has('In sprint')) return 'in_sprint';
  if (names.has('Triaged')) return 'investigating';
  return null;
}

/** True when `next` moves the bug forward (never back to Open after it was confirmed, fixed, etc.). */
export function isForward(current, next) {
  return next && next !== current && (STATUS_RANK[next] ?? -1) > (STATUS_RANK[current] ?? -1);
}

/** Forum tag ids for a status and platform. Unknown names are skipped. */
export function tagIds(forumTags, names) {
  return names.filter(Boolean)
    .map((name) => (forumTags || []).find((tag) => tag.name === name)?.id)
    .filter(Boolean)
    .slice(0, 5);
}

/** The public bug post (thread name, tags, embed data). */
export function bugPost(bug, forumTags = []) {
  const ref = bugRef(bug.id);
  const fields = [
    { name: 'What players see', value: sanitize(bug.details, 1024) },
    { name: 'Where', value: bug.platform || 'Not said', inline: true },
    { name: 'Status', value: STATUS_LABEL[bug.status] || STATUS_LABEL.open, inline: true },
  ];
  if (bug.status === 'confirmed' || (bug.confirmations?.length || 0) > 0) {
    fields.push({ name: 'Seen by', value: `${(bug.confirmations?.length || 0) + 1} players`, inline: true });
  }
  if (bug.fixed_version) fields.push({ name: 'Fixed in', value: bug.release_thread_id ? `${bug.fixed_version} · <#${bug.release_thread_id}>` : bug.fixed_version, inline: true });
  if (bug.fix_thread_id) fields.push({ name: 'Fix', value: `<#${bug.fix_thread_id}>`, inline: true });
  return {
    name: clip(`${ref} · ${sanitize(bug.title, 90)}`, 100),
    appliedTags: tagIds(forumTags, [STATUS_TAGS[bug.status], bug.platform]),
    embed: {
      title: clip(`🐞 ${ref} · ${sanitize(bug.title, 200)}`, 256),
      description: bug.status === 'fixed'
        ? 'This bug is fixed. Still seeing it after updating? Reply here.'
        : '**Seen it too?** Reply here with your device and what happened. When two other players confirm it, it is marked Confirmed.',
      color: COLORS[bug.status] ?? COLORS.open,
      fields,
      footer: { text: 'Emerald Acres · tracked automatically by The Purge' },
    },
  };
}

/** The post in the fixes forum for a fixed bug. */
export function fixPost(bug, { version, releaseThreadId, fixLine, releaseTagNames = [] }, forumTags = []) {
  const names = PLATFORM_TAGS.filter((name) => releaseTagNames.includes(name) || bug.platform === name);
  if (releaseTagNames.includes('Hotfix')) names.push('Hotfix');
  return {
    name: clip(`✅ ${sanitize(bug.title, 95)}`, 100),
    appliedTags: tagIds(forumTags, names),
    embed: {
      title: clip(`✅ ${sanitize(bug.title, 240)}`, 256),
      color: COLORS.fixed,
      fields: [
        { name: '🐞 What happened', value: sanitize(bug.details, 1024) },
        { name: '🔧 Fix', value: clip(fixLine || 'Fixed in this release. The release notes have the details.', 1024) },
        { name: '📦 Shipped in', value: releaseThreadId ? `${version || 'latest'} · <#${releaseThreadId}>` : (version || 'latest'), inline: true },
        { name: '🔗 Bug report', value: `${bugRef(bug.id)} · <#${bug.thread_id}>`, inline: true },
      ],
      footer: { text: 'Emerald Acres · Community' },
    },
  };
}

function clip(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// ---------- storage ----------

const configCache = new Map();

export async function loadBugConfig(db, guildId) {
  const hit = configCache.get(guildId);
  if (hit && hit.at > Date.now() - 60_000) return hit.config;
  const result = await db.query("SELECT enabled, config FROM module_settings WHERE guild_id = $1 AND module_name = 'bugs'", [guildId]);
  const row = result.rows[0];
  const config = row?.enabled && row.config?.bugForumId ? { confirmAfter: 2, ...row.config } : null;
  configCache.set(guildId, { at: Date.now(), config });
  return config;
}

export function clearBugConfigCache() { configCache.clear(); }

async function getBug(db, guildId, where, value) {
  const result = await db.query(`SELECT * FROM bug_reports WHERE guild_id = $1 AND ${where} = $2`, [guildId, value]);
  return result.rows[0] || null;
}

async function saveBug(db, bug) {
  const result = await db.query(
    `UPDATE bug_reports SET status = $2, confirmations = $3, fixed_version = $4, release_thread_id = $5,
       fix_thread_id = $6, thread_id = $7, story_thread_id = $8, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [bug.id, bug.status, bug.confirmations || [], bug.fixed_version, bug.release_thread_id, bug.fix_thread_id, bug.thread_id, bug.story_thread_id],
  );
  return result.rows[0];
}

// ---------- Discord side ----------

function embedFrom(data) {
  const embed = new EmbedBuilder().setTitle(data.title).setColor(data.color).addFields(data.fields).setTimestamp(new Date());
  if (data.description) embed.setDescription(data.description);
  if (data.footer) embed.setFooter(data.footer);
  return embed;
}

/**
 * Create the public bug post for a player's Bug ticket. Never throws; returns the bug row or null.
 */
export async function fileBug(context, guild, { title, details, platformText, reporterId, ticketId, storyThreadId }) {
  try {
    const config = await loadBugConfig(context.db, guild.id);
    if (!config) return null;
    const forum = await guild.channels.fetch(config.bugForumId).catch(() => null);
    if (!forum?.threads?.create) return null;
    const platform = detectPlatform(`${platformText || ''} ${details || ''}`);
    const inserted = await context.db.query(
      `INSERT INTO bug_reports (guild_id, title, details, platform, reporter_id, ticket_id, story_thread_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [guild.id, clip(title, 200), clip(details, 1500), platform, reporterId || null, ticketId || null, storyThreadId || null],
    );
    const bug = inserted.rows[0];
    const post = bugPost(bug, forum.availableTags);
    const thread = await forum.threads.create({
      name: post.name,
      appliedTags: post.appliedTags,
      message: { embeds: [embedFrom(post.embed)], allowedMentions: { parse: [] } },
    });
    bug.thread_id = thread.id;
    const saved = await saveBug(context.db, bug);
    await context.audit?.record({ guildId: guild.id, actorId: reporterId, targetId: thread.id, action: 'bugs.filed', source: 'discord', details: { bug: bugRef(bug.id), ticketId } });
    return saved;
  } catch (error) {
    console.warn('[bugs] file failed:', error.message);
    return null;
  }
}

/** Rewrite the bug post's tags and embed to match the row. */
async function refreshBugPost(guild, bug) {
  if (!bug.thread_id) return;
  const thread = await guild.channels.fetch(bug.thread_id).catch(() => null);
  if (!thread) return;
  const post = bugPost(bug, thread.parent?.availableTags || []);
  if (thread.archived) await thread.setArchived(false).catch(() => {});
  await thread.edit({ ...(thread.name !== post.name ? { name: post.name } : {}), appliedTags: post.appliedTags }).catch((e) => console.warn('[bugs] tag edit failed:', e.message));
  const starter = await thread.fetchStarterMessage().catch(() => null);
  if (starter?.author?.id === guild.client.user.id) {
    await starter.edit({ embeds: [embedFrom(post.embed)], allowedMentions: { parse: [] } }).catch(() => {});
  }
  return thread;
}

async function tellReporter(context, guild, bug, text) {
  if (!bug.ticket_id) return;
  const result = await context.db.query("SELECT channel_id FROM tickets WHERE id = $1 AND status = 'open'", [bug.ticket_id]);
  const channelId = result.rows[0]?.channel_id;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (channel?.isTextBased()) {
    await channel.send({ content: bug.reporter_id ? `<@${bug.reporter_id}> ${text}` : text, allowedMentions: { users: bug.reporter_id ? [bug.reporter_id] : [] } }).catch(() => {});
  }
}

async function setStatus(context, guild, bug, status, note) {
  if (!isForward(bug.status, status)) return bug;
  bug.status = status;
  const saved = await saveBug(context.db, bug);
  const thread = await refreshBugPost(guild, saved);
  if (thread && note) await thread.send({ content: note, allowedMentions: { parse: [] } }).catch(() => {});
  if (thread && status === 'wont_fix') await thread.setArchived(true).catch(() => {});
  await context.audit?.record({ guildId: guild.id, targetId: bug.thread_id, action: 'bugs.status', source: 'discord', details: { bug: bugRef(bug.id), status } });
  return saved;
}

/** A player replied in a bug post: count distinct players and confirm automatically. */
export async function handleBugReply(context, message, config) {
  const bug = await getBug(context.db, message.guild.id, 'thread_id', message.channelId);
  if (!bug || bug.status !== 'open') return;
  const author = message.author.id;
  const list = bug.confirmations || [];
  if (author === bug.reporter_id || list.includes(author)) return;
  bug.confirmations = [...list, author];
  if (bug.confirmations.length >= (config.confirmAfter || 2)) {
    await setStatus(context, message.guild, bug, 'confirmed', `🟠 **Confirmed.** ${bug.confirmations.length + 1} players have seen this. It goes to the team's backlog for the next sprint.`);
  } else {
    await saveBug(context.db, bug);
    await refreshBugPost(message.guild, bug);
  }
}

/** A backlog story's tags changed: the linked bug follows. */
export async function handleBacklogUpdate(context, thread) {
  const bug = await getBug(context.db, thread.guild.id, 'story_thread_id', thread.id);
  if (!bug) return;
  const names = (thread.appliedTags || []).map((id) => thread.parent?.availableTags?.find((tag) => tag.id === id)?.name).filter(Boolean);
  const status = statusFromBacklogTags(names);
  if (!status || !isForward(bug.status, status)) return;
  const notes = {
    investigating: '🔍 **Investigating.** The team is looking into this.',
    in_sprint: '🏃 **In sprint.** A fix is being worked on now.',
    fixed: '✅ **Fixed.** The fix is done and goes out with the next update.',
    wont_fix: '⚪ **Not planned.** The team looked at this and will not change it for now. Thanks for reporting.',
  };
  const saved = await setStatus(context, thread.guild, bug, status, notes[status]);
  if (status === 'fixed') await tellReporter(context, thread.guild, saved, `good news: your bug ${bugRef(bug.id)} is fixed and goes out with the next update. <#${bug.thread_id}>`);
}

/** A release-notes post: every BUG-<n> it mentions is marked fixed, with a linked fixes post. */
export async function handleReleasePost(context, message, config) {
  const guild = message.guild;
  const ids = parseBugRefs(messageText(message));
  if (!ids.length) return;
  const thread = message.channel;
  const releaseTagNames = (thread.appliedTags || []).map((id) => thread.parent?.availableTags?.find((tag) => tag.id === id)?.name).filter(Boolean);
  const version = releaseVersion(thread.name, message.embeds?.[0]?.title);
  const fixForum = config.fixForumId ? await guild.channels.fetch(config.fixForumId).catch(() => null) : null;

  for (const id of ids) {
    const result = await context.db.query('SELECT * FROM bug_reports WHERE guild_id = $1 AND id = $2', [guild.id, id]);
    const bug = result.rows[0];
    if (!bug || bug.release_thread_id) continue; // unknown, or already linked to a release
    bug.fixed_version = version;
    bug.release_thread_id = thread.id;
    bug.status = 'fixed';
    if (fixForum?.threads?.create && !bug.fix_thread_id) {
      const post = fixPost(bug, { version, releaseThreadId: thread.id, fixLine: fixLineFor(message, id), releaseTagNames }, fixForum.availableTags);
      const fix = await fixForum.threads.create({ name: post.name, appliedTags: post.appliedTags, message: { embeds: [embedFrom(post.embed)], allowedMentions: { parse: [] } } }).catch((e) => { console.warn('[bugs] fix post failed:', e.message); return null; });
      if (fix) bug.fix_thread_id = fix.id;
    }
    const saved = await saveBug(context.db, bug);
    const bugThread = await refreshBugPost(guild, saved);
    if (bugThread) await bugThread.send({ content: `✅ **Fixed in ${version || 'the latest update'}.** Release notes: <#${thread.id}>${saved.fix_thread_id ? ` · Fix: <#${saved.fix_thread_id}>` : ''}`, allowedMentions: { parse: [] } }).catch(() => {});
    await tellReporter(context, guild, saved, `your bug ${bugRef(id)} is fixed in ${version || 'the latest update'}. Release notes: <#${thread.id}>`);
    await context.audit?.record({ guildId: guild.id, targetId: bug.thread_id, action: 'bugs.fixed', source: 'discord', details: { bug: bugRef(id), version, release: thread.id } });
  }
}

/** messageCreate / messageUpdate router. */
export async function handleBugMessage(context, message) {
  if (!message.guild || !message.channel?.isThread?.()) return;
  const config = await loadBugConfig(context.db, message.guild.id);
  if (!config) return;
  const parentId = message.channel.parentId;
  if (parentId === config.releaseForumId && message.id === message.channelId) {
    await handleReleasePost(context, message, config);
    return;
  }
  if (parentId === config.bugForumId && !message.author?.bot && message.id !== message.channelId) {
    await handleBugReply(context, message, config);
  }
}

export async function handleBugThreadUpdate(context, oldThread, newThread) {
  if (!newThread.guild) return;
  const config = await loadBugConfig(context.db, newThread.guild.id);
  if (!config?.backlogForumId || newThread.parentId !== config.backlogForumId) return;
  const before = [...(oldThread?.appliedTags || [])].sort().join(',');
  const after = [...(newThread.appliedTags || [])].sort().join(',');
  if (before === after) return;
  await handleBacklogUpdate(context, newThread);
}
