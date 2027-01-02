import { SlashCommandBuilder, ChannelType } from 'discord.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

import report from './modules/report.js';
import reportSetchannel from './modules/report_setchannel.js';
import { setupCallMod } from './callmod.js';

export default {
    data: new SlashCommandBuilder()
        .setName('report')
        .setDescription('Report a user to server staff, or configure where reports are sent.')
        .setDMPermission(false)
        .addSubcommand(subcommand =>
            subcommand
                .setName('file')
                .setDescription('Report a user to the server moderation team.')
                .addUserOption(option =>
                    option
                        .setName('user')
                        .setDescription('The user you want to report.')
                        .setRequired(true),
                )
                .addStringOption(option =>
                    option
                        .setName('reason')
                        .setDescription('The reason for the report (be detailed).')
                        .setRequired(true)
                        .setMaxLength(500),
                ),
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('setchannel')
                .setDescription('Set the channel where user reports are sent. (Manage Server required)')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('The text channel to receive reports.')
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                ),
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('modsetup')
                .setDescription('Set the channel and role for /callmod. (Manage Server required)')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Where the alerts go.')
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )
                .addRoleOption(option =>
                    option
                        .setName('role')
                        .setDescription('Who gets pinged.')
                        .setRequired(true),
                ),
        ),
    category: 'Utility',

    async execute(interaction, config, client) {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'file') {
            return await report.execute(interaction, config, client);
        }

        if (subcommand === 'setchannel') {
            return await reportSetchannel.execute(interaction, config, client);
        }

        if (subcommand === 'modsetup') {
            return await setupCallMod(interaction, client);
        }

        return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Unknown subcommand.' });
    },
};