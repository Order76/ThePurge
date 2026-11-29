// "▶ Play" buttons for Purple Hat Games web builds. Custom id: play:<slug>.
// Each click asks the phgames.us mint API for a fresh one-use link and shows it only to the clicker.
// The link plays for 1 hour from first open; an unused link dies at expiresAt. The mint token is read
// from the environment (PHG_PLAY_MINT_TOKEN) and never logged.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

export const DEFAULT_MINT_URL = 'https://phgames.us/api/play/mint';
const COOLDOWN_MS = 3000;
const lastClick = new Map();

export function playButtonId(slug) { return `play:${slug}`; }

export function parsePlayButtonId(customId) {
  const [ns, slug, extra] = String(customId || '').split(':');
  if (ns !== 'play' || extra !== undefined || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug || '')) return null;
  return { slug };
}

/** Bot-side mirror of the server's 1-per-3-seconds limit. Returns seconds to wait, or 0. */
export function cooldownLeft(userId, now = Date.now(), map = lastClick) {
  const last = map.get(userId);
  if (last !== undefined && now - last < COOLDOWN_MS) return Math.ceil((COOLDOWN_MS - (now - last)) / 1000);
  map.set(userId, now);
  return 0;
}

export function mintErrorText(error, retryAfter) {
  switch (error) {
    case 'not_available': return 'This game has no web build yet. Check back soon.';
    case 'unknown_game': return 'That game is not in the web-play list. Please tell a moderator.';
    case 'rate_limited': return `Too many links. Try again in ${Number(retryAfter) > 0 ? `${Math.ceil(Number(retryAfter))} seconds` : 'a little while'}.`;
    case 'unauthorized':
    case 'not_configured': return 'Web play is not set up yet. Please tell a moderator.';
    default: return 'The play server did not answer. Try again in a minute.';
  }
}

/** Text + link button shown to the member. */
export function playReply({ url, title, expiresAt, playWindowSeconds }) {
  const minutes = Math.round((Number(playWindowSeconds) || 3600) / 60);
  const window = minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`;
  const ts = Math.floor(new Date(expiresAt).getTime() / 1000);
  const lines = [
    `🎮 **${title}**: your private play link is ready.`,
    `It works for **${window} after you start**, for you only. Don't share it.`,
  ];
  if (Number.isFinite(ts)) lines.push(`Open it before <t:${ts}:t> (<t:${ts}:R>). Need another one? Press Play again.`);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`Play ${title}`.slice(0, 80)).setURL(url),
  );
  return { content: lines.join('\n'), components: [row] };
}

export async function mintPlayLink({ slug, userId, guildId }, { env = process.env, fetchImpl = fetch } = {}) {
  const token = env.PHG_PLAY_MINT_TOKEN;
  if (!token) return { ok: false, error: 'not_configured' };
  let res;
  try {
    res = await fetchImpl(env.PHG_PLAY_MINT_URL || DEFAULT_MINT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: slug, discordUserId: userId, guildId }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { ok: false, error: 'server_error' };
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.ok && /^https:\/\//.test(body.url || '')) return body;
  return { ok: false, error: body?.error || 'server_error', retryAfter: body?.retryAfter };
}

export async function handlePlayButton(context, interaction, deps = {}) {
  const parsed = parsePlayButtonId(interaction.customId);
  if (!parsed) return;
  const wait = cooldownLeft(interaction.user.id);
  if (wait) {
    await interaction.reply({ content: `One moment, try again in ${wait}s.`, ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const result = await mintPlayLink({ slug: parsed.slug, userId: interaction.user.id, guildId: interaction.guild?.id }, deps);
  if (!result.ok) {
    await interaction.editReply({ content: `⚠️ ${mintErrorText(result.error, result.retryAfter)}` });
  } else {
    await interaction.editReply(playReply({ ...result, title: result.title || parsed.slug }));
  }
  await context.audit?.record({
    guildId: interaction.guild?.id,
    actorId: interaction.user.id,
    targetId: interaction.user.id,
    action: result.ok ? 'play.link_minted' : 'play.link_failed',
    source: 'discord',
    details: { game: parsed.slug, error: result.ok ? undefined : result.error },
  }).catch(() => {});
}
