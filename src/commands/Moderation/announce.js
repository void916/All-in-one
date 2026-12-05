import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
} from 'discord.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export default {
    data: new SlashCommandBuilder()
        .setName('announce')
        .setDescription('Write a plain announcement; the bot formats it with emojis and headings.')
        .addChannelOption((option) =>
            option
                .setName('channel')
                .setDescription('Channel to post the announcement in')
                .addChannelTypes(...TEXT_CHANNEL_TYPES)
                .setRequired(true),
        )
        .addRoleOption((option) =>
            option
                .setName('ping')
                .setDescription('Role to ping with the announcement (optional)')
                .setRequired(false),
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .setDMPermission(false),
    category: 'moderation',
    abuseProtection: { maxAttempts: 6, windowMs: 60_000 },

    async execute(interaction) {
        const channel = interaction.options.getChannel('channel');
        const role = interaction.options.getRole('ping');

        const botPermissions = channel.permissionsFor(interaction.guild.members.me);
        if (!botPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: `I do not have permission to send messages in ${channel}.`,
            });
        }
        if (!channel.permissionsFor(interaction.member)?.has(PermissionFlagsBits.SendMessages)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: `You do not have permission to send messages in ${channel}.`,
            });
        }

        const modal = new ModalBuilder()
            .setCustomId(`announce_modal:${channel.id}:${role ? role.id : '0'}`)
            .setTitle('New Announcement')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('text')
                        .setLabel('Write it plain - the bot adds the style')
                        .setStyle(TextInputStyle.Paragraph)
                        .setPlaceholder('First line = title.\nLines ending with : become headings.\nStart lines with - for bullets.')
                        .setRequired(true)
                        .setMaxLength(1500),
                ),
            );

        await interaction.showModal(modal);
    },
};
