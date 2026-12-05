import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { formatAnnouncement } from '../../../services/announcementFormatter.js';
import { savePendingAnnouncement } from '../../../services/announcementStore.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';

const MAX_MESSAGE_LENGTH = 2000;

export default {
    name: 'announce_modal',

    async execute(interaction, client, args = []) {
        const [channelId, roleId] = args;
        const channel = interaction.guild?.channels.cache.get(channelId);
        if (!channel) {
            return replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: 'That channel no longer exists. Run `/announce` again.',
            });
        }

        const plain = interaction.fields.getTextInputValue('text');
        const pingText = roleId && roleId !== '0'
            ? (roleId === interaction.guild.id ? '@everyone' : `<@&${roleId}>`)
            : '';
        const formatted = formatAnnouncement(plain, { author: interaction.user.toString() });
        const content = pingText ? `${pingText}\n${formatted}` : formatted;

        if (content.length > MAX_MESSAGE_LENGTH) {
            return replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: `The formatted announcement is ${content.length} characters; Discord allows ${MAX_MESSAGE_LENGTH}. Shorten it and try again.`,
            });
        }

        const token = savePendingAnnouncement({
            userId: interaction.user.id,
            guildId: interaction.guildId,
            channelId,
            roleId: roleId && roleId !== '0' ? roleId : null,
            content,
        });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`announce_post:${token}`).setLabel('Post it').setStyle(ButtonStyle.Success).setEmoji('📣'),
            new ButtonBuilder().setCustomId(`announce_cancel:${token}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
        );

        await interaction.reply({
            content: `**Preview** - this will be posted in ${channel}:\n\n${content}`.slice(0, MAX_MESSAGE_LENGTH),
            components: [row],
            allowedMentions: { parse: [] },
            flags: MessageFlags.Ephemeral,
        });
    },
};
