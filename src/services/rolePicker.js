// Self-assign roles with buttons. Custom id: rolebtn:<group>:<s|m>:<roleId>
//   s = single choice (age, gender, continent, colour): clicking one replaces the others in that group.
//   m = multi choice (languages, genres, platforms): each button toggles its own role.
// Clicking a role you already have removes it. Stateless: the group's roles are the buttons on the same message,
// so no database is needed. Powerful or managed roles are never given.
import { PermissionFlagsBits } from 'discord.js';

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

export function roleButtonId(group, single, roleId) { return `rolebtn:${group}:${single ? 's' : 'm'}:${roleId}`; }

export function parseRoleButtonId(customId) {
  const [ns, group, mode, roleId] = String(customId || '').split(':');
  if (ns !== 'rolebtn' || !group || !/^\d{5,25}$/.test(roleId || '') || !['s', 'm'].includes(mode)) return null;
  return { group, single: mode === 's', roleId };
}

/** Role ids of every button in the same group on this message (message.components as JSON rows). */
export function groupRoleIds(rows, group) {
  const ids = [];
  for (const row of rows || []) {
    for (const component of row.components || []) {
      const parsed = parseRoleButtonId(component.custom_id ?? component.customId);
      if (parsed?.group === group) ids.push(parsed.roleId);
    }
  }
  return ids;
}

/** What one click does: toggle the role; in a single-choice group, also drop the group's other roles. */
export function buttonChange(groupIds, clicked, current, single) {
  const have = new Set(current);
  if (have.has(clicked)) return { add: [], remove: [clicked] };
  const remove = single ? groupIds.filter((id) => id !== clicked && have.has(id)) : [];
  return { add: [clicked], remove };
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
  if (add.length) parts.push(`Added **${add.map(name).join(', ')}**`);
  if (remove.length) parts.push(`Removed **${remove.map(name).join(', ')}**`);
  return parts.length ? `✅ ${parts.join(' · ')}` : 'No change.';
}

export async function handleRoleButton(context, interaction) {
  const parsed = parseRoleButtonId(interaction.customId);
  if (!parsed) return;
  const rows = (interaction.message?.components || []).map((row) => row.toJSON?.() || row);
  const groupIds = groupRoleIds(rows, parsed.group);
  if (!groupIds.includes(parsed.roleId)) return;
  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id);
  const me = interaction.guild.members.me || await interaction.guild.members.fetchMe();
  const top = me.roles.highest.position;
  const roles = interaction.guild.roles.cache;
  const change = buttonChange(groupIds, parsed.roleId, [...member.roles.cache.keys()], parsed.single);
  change.add = change.add.filter((id) => isSafeRole(roles.get(id), top));
  change.remove = change.remove.filter((id) => isSafeRole(roles.get(id), top));
  if (change.add.length) await member.roles.add(change.add, 'Self-assigned in the roles channel');
  if (change.remove.length) await member.roles.remove(change.remove, 'Self-removed in the roles channel');
  await interaction.reply({ content: changeSummary(roles, change), ephemeral: true });
  if (change.add.length || change.remove.length) {
    await context.audit?.record({
      guildId: interaction.guild.id,
      actorId: interaction.user.id,
      targetId: interaction.user.id,
      action: 'roles.self_assigned',
      source: 'discord',
      details: { group: parsed.group, add: change.add, remove: change.remove },
    }).catch(() => {});
  }
}
