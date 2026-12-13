import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { successEmbed, infoEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig, patchGuildConfig } from '../../services/config/guildConfig.js';
import { getAntiPublicPingConfig } from '../../services/protection/antiPublicPingService.js';

export default {
  data: new SlashCommandBuilder()
    .setName('antipublicping')
    .setDescription('Block public pings by non-staff users.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) => sub
      .setName('on')
      .setDescription('Enable anti-public-ping protection.'))
    .addSubcommand((sub) => sub
      .setName('off')
      .setDescription('Disable anti-public-ping protection.'))
    .addSubcommand((sub) => sub
      .setName('status')
      .setDescription('Show the anti-public-ping status.'))
    .addSubcommand((sub) => sub
      .setName('protect')
      .setDescription('Toggle an additional protected staff role.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The staff role to protect')
        .setRequired(true))),
  category: 'moderation',

  async execute(interaction, config, client) {
    const deferred = await InteractionHelper.safeDefer(interaction);
    if (!deferred) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const guildConfig = await getGuildConfig(client, guildId);
    const current = getAntiPublicPingConfig(guildConfig);

    if (sub === 'on') {
      await patchGuildConfig(client, guildId, {
        antiPublicPing: { enabled: true },
      });
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
          'Anti-Public-Ping Enabled',
          '@everyone, @here, and protected staff role mentions from non-staff users will be deleted and logged.',
        )],
      });
    }

    if (sub === 'off') {
      await patchGuildConfig(client, guildId, {
        antiPublicPing: { enabled: false },
      });
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Anti-Public-Ping Disabled', 'Public pings are no longer blocked.')],
      });
    }

    if (sub === 'protect') {
      const role = interaction.options.getRole('role');
      const hasRole = current.protectedRoleIds.includes(role.id);
      const protectedRoleIds = hasRole
        ? current.protectedRoleIds.filter((id) => id !== role.id)
        : [...current.protectedRoleIds, role.id];

      await patchGuildConfig(client, guildId, {
        antiPublicPing: { protectedRoleIds },
      });
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
          'Protected Role Updated',
          `${role} is ${hasRole ? 'no longer protected' : 'now protected'}.`,
        )],
      });
    }

    const protectedRoles = current.protectedRoleIds
      .map((id) => `<@&${id}>`)
      .join(', ') || 'none';

    return InteractionHelper.safeEditReply(interaction, {
      embeds: [infoEmbed(
        `Anti-Public-Ping is ${current.enabled ? 'ON' : 'OFF'}`,
        `**Protected staff roles:** ${protectedRoles}\nConfigured Mod/Admin roles and staff-permission roles are also protected.`,
      )],
    });
  },
};
