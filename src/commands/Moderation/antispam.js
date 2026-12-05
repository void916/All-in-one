import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { successEmbed, infoEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig, patchGuildConfig } from '../../services/config/guildConfig.js';
import { getAntiSpamConfig } from '../../services/protection/antiSpamService.js';

const ACTION_CHOICES = [
    { name: 'Timeout the user', value: 'timeout' },
    { name: 'Kick the user', value: 'kick' },
    { name: 'Only delete the messages', value: 'delete' },
];

export default {
    data: new SlashCommandBuilder()
        .setName('antispam')
        .setDescription('Automatically stop message spam.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
            sub
                .setName('enable')
                .setDescription('Turn anti-spam on (or change its settings).')
                .addIntegerOption((o) => o.setName('max_messages').setDescription('Messages allowed within the interval (default 5)').setMinValue(2).setMaxValue(30))
                .addIntegerOption((o) => o.setName('interval').setDescription('Interval in seconds (default 5)').setMinValue(1).setMaxValue(60))
                .addIntegerOption((o) => o.setName('max_duplicates').setDescription('Identical messages allowed in 15s (default 3)').setMinValue(2).setMaxValue(10))
                .addIntegerOption((o) => o.setName('max_mentions').setDescription('Mentions allowed in one message (default 5)').setMinValue(2).setMaxValue(30))
                .addStringOption((o) => o.setName('action').setDescription('What to do to spammers (default timeout)').addChoices(...ACTION_CHOICES))
                .addIntegerOption((o) => o.setName('timeout_minutes').setDescription('Timeout length in minutes (default 10)').setMinValue(1).setMaxValue(10080)),
        )
        .addSubcommand((sub) => sub.setName('disable').setDescription('Turn anti-spam off.'))
        .addSubcommand((sub) => sub.setName('status').setDescription('Show the anti-spam settings.'))
        .addSubcommand((sub) =>
            sub
                .setName('exempt')
                .setDescription('Toggle a channel or role that anti-spam ignores.')
                .addChannelOption((o) => o.setName('channel').setDescription('Channel (or category) to toggle').addChannelTypes(ChannelType.GuildText, ChannelType.GuildCategory, ChannelType.GuildAnnouncement))
                .addRoleOption((o) => o.setName('role').setDescription('Role to toggle')),
        ),
    category: 'moderation',

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;

        const guildId = interaction.guildId;
        const sub = interaction.options.getSubcommand();
        const current = getAntiSpamConfig(await getGuildConfig(client, guildId));

        if (sub === 'enable') {
            const next = {
                enabled: true,
                maxMessages: interaction.options.getInteger('max_messages') ?? current.maxMessages,
                intervalSeconds: interaction.options.getInteger('interval') ?? current.intervalSeconds,
                maxDuplicates: interaction.options.getInteger('max_duplicates') ?? current.maxDuplicates,
                maxMentions: interaction.options.getInteger('max_mentions') ?? current.maxMentions,
                action: interaction.options.getString('action') ?? current.action,
                timeoutMinutes: interaction.options.getInteger('timeout_minutes') ?? current.timeoutMinutes,
            };
            await patchGuildConfig(client, guildId, { antiSpam: next });
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed('Anti-Spam Enabled', describe({ ...current, ...next }))],
            });
        }

        if (sub === 'disable') {
            await patchGuildConfig(client, guildId, { antiSpam: { enabled: false } });
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed('Anti-Spam Disabled', 'Messages are no longer checked.')],
            });
        }

        if (sub === 'status') {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [infoEmbed(`Anti-Spam is ${current.enabled ? 'ON' : 'OFF'}`, describe(current))],
            });
        }

        const channel = interaction.options.getChannel('channel');
        const role = interaction.options.getRole('role');
        if (!channel && !role) {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [infoEmbed('Exempt', 'Pick a `channel` and/or a `role` to toggle.')],
            });
        }

        const lines = [];
        const patch = {};
        if (channel) {
            const has = current.ignoredChannels.includes(channel.id);
            patch.ignoredChannels = has
                ? current.ignoredChannels.filter((id) => id !== channel.id)
                : [...current.ignoredChannels, channel.id];
            lines.push(`${channel}: ${has ? 'no longer exempt' : 'now exempt'}`);
        }
        if (role) {
            const has = current.ignoredRoles.includes(role.id);
            patch.ignoredRoles = has
                ? current.ignoredRoles.filter((id) => id !== role.id)
                : [...current.ignoredRoles, role.id];
            lines.push(`${role}: ${has ? 'no longer exempt' : 'now exempt'}`);
        }
        await patchGuildConfig(client, guildId, { antiSpam: patch });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Anti-Spam Exemptions Updated', lines.join('\n'))],
        });
    },
};

function describe(cfg) {
    const action = cfg.action === 'timeout'
        ? `Timeout for ${cfg.timeoutMinutes} minute(s)`
        : cfg.action === 'kick' ? 'Kick' : 'Delete messages only';
    return [
        `**Rate limit:** ${cfg.maxMessages} messages in ${cfg.intervalSeconds}s`,
        `**Duplicates:** ${cfg.maxDuplicates} identical messages in 15s`,
        `**Mentions:** ${cfg.maxMentions} in one message`,
        `**Action:** ${action}`,
        `**Exempt channels:** ${cfg.ignoredChannels.map((id) => `<#${id}>`).join(', ') || 'none'}`,
        `**Exempt roles:** ${cfg.ignoredRoles.map((id) => `<@&${id}>`).join(', ') || 'none'}`,
        'Members with Manage Messages or Administrator are always exempt.',
    ].join('\n');
}
