import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { getGuildConfig, patchGuildConfig } from '../../services/config/guildConfig.js';
import { getHoneypotConfig } from '../../services/protection/honeypotService.js';

const ACTION_LABELS = { ban: 'Ban (and delete their last day of messages)', kick: 'Kick', timeout: 'Timeout for 24 hours' };

export default {
    data: new SlashCommandBuilder()
        .setName('honeypot')
        .setDescription('A trap channel: anyone who posts in it is punished automatically.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
            sub
                .setName('setup')
                .setDescription('Set the honeypot channel.')
                .addChannelOption((o) => o.setName('channel').setDescription('The trap channel').addChannelTypes(ChannelType.GuildText).setRequired(true))
                .addStringOption((o) =>
                    o.setName('action').setDescription('What happens to whoever posts in it (default ban)').addChoices(
                        { name: 'Ban', value: 'ban' },
                        { name: 'Kick', value: 'kick' },
                        { name: 'Timeout 24 hours', value: 'timeout' },
                    ),
                ),
        )
        .addSubcommand((sub) => sub.setName('disable').setDescription('Turn the honeypot off.'))
        .addSubcommand((sub) => sub.setName('status').setDescription('Show the honeypot settings.')),
    category: 'moderation',

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) return;

        const guildId = interaction.guildId;
        const sub = interaction.options.getSubcommand();
        const current = getHoneypotConfig(await getGuildConfig(client, guildId));

        if (sub === 'setup') {
            const channel = interaction.options.getChannel('channel');
            const action = interaction.options.getString('action') || 'ban';
            const me = interaction.guild.members.me;
            const perms = me ? channel.permissionsFor(me) : null;

            if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages])) {
                throw new TitanBotError(
                    'Missing honeypot channel permissions',
                    ErrorTypes.PERMISSION,
                    'I need **View Channel**, **Send Messages** and **Manage Messages** in that channel.',
                );
            }
            const needed = action === 'ban' ? PermissionFlagsBits.BanMembers
                : action === 'kick' ? PermissionFlagsBits.KickMembers
                    : PermissionFlagsBits.ModerateMembers;
            if (!me.permissions.has(needed)) {
                throw new TitanBotError(
                    'Missing honeypot action permission',
                    ErrorTypes.PERMISSION,
                    `I need the permission to ${action} members for that action.`,
                );
            }

            let messageId = null;
            try {
                const sent = await channel.send({
                    embeds: [warningEmbed(
                        'DO NOT POST HERE',
                        `This channel is a security trap. Anyone who sends a message here is automatically ${action === 'ban' ? 'banned' : action === 'kick' ? 'kicked' : 'timed out'}.`,
                    )],
                });
                messageId = sent.id;
            } catch {
                // the warning is a courtesy; the trap works without it
            }

            await patchGuildConfig(client, guildId, {
                honeypot: { enabled: true, channelId: channel.id, messageId, action },
            });

            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    'Honeypot Set',
                    `Channel: ${channel}\nAction: ${ACTION_LABELS[action]}\nMembers with Manage Messages, Manage Server or Administrator are never punished.\n\nTip: put the channel near the top of the list and let @everyone see and write in it.`,
                )],
            });
        }

        if (sub === 'disable') {
            await patchGuildConfig(client, guildId, { honeypot: { enabled: false } });
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed('Honeypot Disabled', 'Posting in the channel no longer punishes anyone.')],
            });
        }

        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed(
                `Honeypot is ${current.enabled ? 'ON' : 'OFF'}`,
                current.channelId
                    ? `Channel: <#${current.channelId}>\nAction: ${ACTION_LABELS[current.action] || current.action}`
                    : 'No channel set. Use `/honeypot setup`.',
            )],
        });
    },
};
