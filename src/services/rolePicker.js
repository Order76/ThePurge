// Self-assign roles from dropdown menus (custom id rolepick:<group>). Stateless: the roles a menu may hand out are
// exactly the role ids in its own options, so no database is needed and Discord rejects values that are not options.
// Picking the "none" option (or nothing) removes every role of that menu. Powerful or managed roles are never given.
import { PermissionFlagsBits } from 'discord.js';

export const NONE = 'none';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.MentionEveryone,
];

export function rolePickId(group) { return `rolepick:${group}`; }

/** Which roles to add and remove. `offered` = role ids in the menu, `picked` = the values chosen, `current` = member's role ids. */
export function roleChanges(offered, picked, current) {
  const offer = new Set(offered.filter((id) => id !== NONE));
  const want = picked.includes(NONE) ? new Set() : new Set(picked.filter((id) => offer.has(id)));
  const have = new Set(current);
  return {
    add: [...want].filter((id) => !have.has(id)),
    remove: [...offer].filter((id) => have.has(id) && !want.has(id)),
  };
}

/** True when a role is safe to self-assign: exists, not managed, no staff powers, below the bot's top role. */
export function isSafeRole(role, botTopPosition) {
  if (!role || role.managed || role.id === role.guild?.id) return false;
  if (DANGEROUS.some((flag) => role.permissions?.has?.(flag, false))) return false;
  return role.position < botTopPosition;
}

/** Short reply text listing what changed. */
export function changeSummary(guildRoles, { add, remove }) {
  const name = (id) => guildRoles.get?.(id)?.name || 'role';
  const parts = [];
  if (add.length) parts.push(`Added: ${add.map(name).join(', ')}`);
  if (remove.length) parts.push(`Removed: ${remove.map(name).join(', ')}`);
  return parts.length ? `✅ ${parts.join(' · ')}` : 'No change: you already have exactly those roles.';
}

export async function handleRolePick(context, interaction) {
  const offered = (interaction.component?.options || []).map((option) => option.value);
  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id);
  const me = interaction.guild.members.me || await interaction.guild.members.fetchMe();
  const top = me.roles.highest.position;
  const changes = roleChanges(offered, interaction.values || [], [...member.roles.cache.keys()]);
  const roles = interaction.guild.roles.cache;
  changes.add = changes.add.filter((id) => isSafeRole(roles.get(id), top));
  changes.remove = changes.remove.filter((id) => isSafeRole(roles.get(id), top));
  if (changes.add.length) await member.roles.add(changes.add, 'Self-assigned in the roles channel');
  if (changes.remove.length) await member.roles.remove(changes.remove, 'Self-removed in the roles channel');
  await interaction.reply({ content: changeSummary(roles, changes), ephemeral: true });
  if (changes.add.length || changes.remove.length) {
    await context.audit?.record({
      guildId: interaction.guild.id,
      actorId: interaction.user.id,
      targetId: interaction.user.id,
      action: 'roles.self_assigned',
      source: 'discord',
      details: { menu: interaction.customId, add: changes.add, remove: changes.remove },
    }).catch(() => {});
  }
}
