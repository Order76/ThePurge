// Newcomer clean-up: when someone gets the verified (Member) role, delete what they left in the newcomer area,
// so members never see it and the area stays tidy for the next arrivals.
// Settings: verification module config, key newcomerCategoryId (a category; every text channel in it is cleaned).
// Deleted: the person's own messages, and bot messages that mention them (welcome pings, verify replies).

export const SCAN_LIMIT = 500; // newest messages checked per channel
const BULK_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000 - 60 * 1000; // Discord bulk delete only takes messages under 14 days

/** Which of these messages to delete for userId. Pure; messages are {id, authorId, authorBot, mentionIds, createdTimestamp}. */
export function pickMessages(messages, userId, botId, now = Date.now()) {
  const bulk = [];
  const single = [];
  for (const m of messages) {
    const own = m.authorId === userId;
    const aboutThem = m.authorId === botId && (m.mentionIds || []).includes(userId);
    if (!own && !aboutThem) continue;
    (now - m.createdTimestamp < BULK_MAX_AGE_MS ? bulk : single).push(m.id);
  }
  return { bulk, single };
}

/** True when this update gave the member the verified role (or we can't tell because "before" was not cached). */
export function gainedRole(before, after, roleId) {
  if (!roleId || !after?.roles?.cache?.has?.(roleId)) return false;
  if (before?.partial || !before?.roles?.cache) return true;
  return !before.roles.cache.has(roleId);
}

async function recentMessages(channel) {
  const out = [];
  let before;
  while (out.length < SCAN_LIMIT) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch?.size) break;
    for (const m of batch.values()) {
      out.push({ id: m.id, authorId: m.author?.id, authorBot: Boolean(m.author?.bot), mentionIds: [...(m.mentions?.users?.keys?.() || [])], createdTimestamp: m.createdTimestamp });
    }
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return out;
}

/** Delete the member's newcomer-area messages. Never throws; returns how many were deleted. */
export async function cleanNewcomerMessages(member, settings) {
  const categoryId = settings?.newcomerCategoryId;
  if (!categoryId) return 0;
  const guild = member.guild;
  const botId = guild.members.me?.id || guild.client?.user?.id;
  const channels = guild.channels.cache.filter((c) => c.parentId === categoryId && c.isTextBased?.());
  let deleted = 0;
  for (const channel of channels.values()) {
    try {
      const { bulk, single } = pickMessages(await recentMessages(channel), member.id, botId);
      for (let i = 0; i < bulk.length; i += 100) {
        const ids = bulk.slice(i, i + 100);
        if (ids.length === 1) { await channel.messages.delete(ids[0]).catch(() => null); deleted += 1; continue; }
        const done = await channel.bulkDelete(ids, true).catch(() => null);
        deleted += done?.size || 0;
      }
      for (const id of single) { if (await channel.messages.delete(id).then(() => true).catch(() => false)) deleted += 1; }
    } catch (error) {
      console.error(`[newcomer-cleanup] ${guild.name} #${channel.name}: ${error.message}`);
    }
  }
  return deleted;
}
