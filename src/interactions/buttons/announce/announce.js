import { PermissionFlagsBits, MessageFlags } from 'discord.js';
import { getPendingAnnouncement, deletePendingAnnouncement } from '../../../services/announcementStore.js';
import { logEvent } from '../../../utils/moderation.js';
import { logger } from '../../../utils/logger.js';

async function deny(interaction, text) {
    return interaction.update({ content: text, components: [], allowedMentions: { parse: [] } });
}

const postButton = {
    name: 'announce_post',

    async execute(interaction, client, args = []) {
        const token = args[0];
        const entry = getPendingAnnouncement(token);

        if (!entry || entry.userId !== interaction.user.id || entry.guildId !== interaction.guildId) {
            return deny(interaction, 'This announcement expired. Run `/announce` again.');
        }
        if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
            return deny(interaction, 'You need the Manage Messages permission to post announcements.');
        }

        const channel = interaction.guild.channels.cache.get(entry.channelId);
        const botPerms = channel?.permissionsFor(interaction.guild.members.me);
        if (!channel || !botPerms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
            return deny(interaction, 'I can no longer send messages in that channel.');
        }

        try {
            const allowedMentions = entry.roleId
                ? (entry.roleId === interaction.guild.id ? { parse: ['everyone'] } : { roles: [entry.roleId] })
                : { parse: [] };
            const sent = await channel.send({ content: entry.content, allowedMentions });
            deletePendingAnnouncement(token);

            await logEvent({
                client,
                guild: interaction.guild,
                event: {
                    action: 'Announcement Posted',
                    target: `${channel} (${channel.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason: entry.content.length > 200 ? `${entry.content.slice(0, 197)}...` : entry.content,
                    metadata: { channelId: channel.id, messageId: sent.id, moderatorId: interaction.user.id },
                },
            }).catch((error) => logger.debug(`Announcement log failed: ${error.message}`));

            return interaction.update({
                content: `Announcement posted in ${channel}. [Jump to message](${sent.url})`,
                components: [],
                allowedMentions: { parse: [] },
            });
        } catch (error) {
            logger.error('Failed to post announcement', { error: error.message, guildId: interaction.guildId });
            return deny(interaction, 'Could not post the announcement. Check my permissions in that channel.');
        }
    },
};

const cancelButton = {
    name: 'announce_cancel',

    async execute(interaction, client, args = []) {
        deletePendingAnnouncement(args[0]);
        return interaction.update({ content: 'Announcement cancelled.', components: [], allowedMentions: { parse: [] } });
    },
};

export default [postButton, cancelButton];
