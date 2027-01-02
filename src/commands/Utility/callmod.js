import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

const COOLDOWN_MS = 60_000;
const lastCall = new Map();

const fail = (interaction, message, type = ErrorTypes.UNKNOWN) =>
    replyUserError(interaction, { type, message });

// Used by /report modsetup
export async function setupCallMod(interaction, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return fail(interaction, 'You need **Manage Server** to set this up.', ErrorTypes.PERMISSION);
    }

    const channel = interaction.options.getChannel('channel');
    const role = interaction.options.getRole('role');
    const perms = channel.permissionsFor(interaction.guild.members.me);

    if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
        return fail(interaction, `I need View Channel, Send Messages and Embed Links in ${channel}.`);
    }
    if (role.id === interaction.guildId || !(role.mentionable || perms.has('MentionEveryone'))) {
        return fail(interaction, "I can't ping that role. Pick your mod role and make it mentionable.");
    }

    await updateGuildConfig(client, interaction.guildId, {
        callModChannelId: channel.id,
        callModRoleId: role.id,
    });

    return InteractionHelper.safeReply(interaction, {
        embeds: [successEmbed('Mod Calls Set', `Alerts go to ${channel} and ping ${role}.`)],
        ephemeral: true,
    });
}

export default {
    data: new SlashCommandBuilder()
        .setName('callmod')
        .setDescription('Call a moderator for help.')
        .setDMPermission(false)
        .addStringOption(option =>
            option
                .setName('reason')
                .setDescription('What do you need help with?')
                .setRequired(true)
                .setMaxLength(500),
        ),
    category: 'Utility',

    async execute(interaction, config, client) {
        if (!(await InteractionHelper.safeDefer(interaction, { ephemeral: true }))) return;

        const settings = await getGuildConfig(client, interaction.guildId);
        const channel = settings.callModChannelId
            && await interaction.guild.channels.fetch(settings.callModChannelId).catch(() => null);
        const role = settings.callModRoleId
            && interaction.guild.roles.cache.get(settings.callModRoleId);

        if (!channel || !role) {
            return fail(interaction, 'Not set up yet. Ask an admin to run `/report modsetup`.');
        }

        const key = `${interaction.guildId}:${interaction.user.id}`;
        const wait = COOLDOWN_MS - (Date.now() - (lastCall.get(key) ?? 0));
        if (wait > 0) {
            return fail(interaction, `Wait ${Math.ceil(wait / 1000)}s before calling again.`);
        }

        await channel.send({
            content: `${role}`,
            embeds: [createEmbed({
                title: '🚨 A moderator is needed',
                description: interaction.options.getString('reason'),
                color: 'error',
                fields: [
                    { name: 'Member', value: `${interaction.user} (${interaction.user.id})` },
                    { name: 'Channel', value: `<#${interaction.channelId}>` },
                ],
            })],
            allowedMentions: { roles: [role.id] },
        });
        lastCall.set(key, Date.now());

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Mod Called', 'A moderator has been pinged.')],
        });
    },
};
