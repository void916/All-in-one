import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import { handleInteractionError, replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

import { DEFAULT_PANEL_ID, resolveTicketPanel, slugifyPanelName, panelCustomId, normalizePanelStyle, normalizePanelColor } from '../../utils/ticket/ticketPanels.js';
import ticketConfig from './modules/ticket_dashboard.js';

export default {
    data: new SlashCommandBuilder()
        .setName("ticket")
        .setDescription("Manages the server's ticket system.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addSubcommand((subcommand) =>
            subcommand
                .setName("setup")
                .setDescription(
                    "Sets up the ticket creation panel in a specified channel.",
                )
                .addChannelOption((option) =>
                    option
.setName("panel_channel")
                        .setDescription(
                            "The channel where the ticket panel will be sent.",
                        )
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )

                .addStringOption((option) =>
                    option
                        .setName("panel_message")
                        .setDescription(
                            "The main message/description for the ticket panel.",
                        )
                        .setRequired(true),
                )
                .addStringOption((option) =>
                    option
                        .setName("button_label")
                        .setDescription(
                            "The label for the ticket creation button (default: Create Ticket)",
                        )
                        .setRequired(false),
                )
                .addChannelOption((option) =>
                    option
                        .setName("category")
                        .setDescription(
                            "The category where new tickets will be created (optional).",
                        )
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addChannelOption((option) =>
                    option
                        .setName("closed_category")
                        .setDescription(
                            "The category where closed tickets will be moved (optional).",
                        )
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false),
                )
                .addRoleOption((option) =>
                    option
                        .setName("staff_role")
                        .setDescription(
                            "The role that can access tickets (optional).",
                        )
                        .setRequired(false),
                )
                .addIntegerOption((option) =>
                    option
                        .setName("max_tickets_per_user")
                        .setDescription("Maximum number of tickets a user can create (default: 3)")
                        .setMinValue(1)
                        .setMaxValue(10)
                        .setRequired(false),
                )
                .addBooleanOption((option) =>
                    option
                        .setName("dm_on_close")
                        .setDescription("Send DM to user when their ticket is closed (default: true)")
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName("button_emoji")
                        .setDescription("Emoji shown on the ticket button (for example 🎫)")
                        .setMaxLength(100)
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName("button_style")
                        .setDescription("Color/style of the ticket button")
                        .addChoices(
                            { name: 'Primary (Blurple)', value: 'Primary' },
                            { name: 'Secondary (Grey)', value: 'Secondary' },
                            { name: 'Success (Green)', value: 'Success' },
                            { name: 'Danger (Red)', value: 'Danger' },
                        )
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName("panel_color")
                        .setDescription("Panel embed color in hex format (for example #5865F2)")
                        .setMaxLength(7)
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName("name")
                        .setDescription("Name for an additional ticket panel (e.g. Reports). Required after the first panel.")
                        .setMaxLength(30)
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("multipanel")
                .setDescription("Post one panel with a button for each of your ticket types.")
                .addChannelOption((option) =>
                    option
                        .setName("panel_channel")
                        .setDescription("The channel where the panel will be sent.")
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )
                .addStringOption((option) =>
                    option
                        .setName("panel_message")
                        .setDescription("The message shown above the buttons.")
                        .setRequired(true),
                )
                .addStringOption((option) =>
                    option
                        .setName("panels")
                        .setDescription("Panel names, comma separated (default: all). Use \"default\" for the first panel.")
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName("panel_color")
                        .setDescription("Multipanel embed color in hex format (for example #5865F2)")
                        .setMaxLength(7)
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("customize")
                .setDescription("Set your own titles, questions and button emoji.")
                .addStringOption((o) => o.setName("panel").setDescription("Panel name (leave empty for the first panel)").setMaxLength(30))
                .addStringOption((o) => o.setName("panel_title").setDescription("Title on the panel, exactly as typed").setMaxLength(200))
                .addStringOption((o) => o.setName("ticket_title").setDescription("Title inside each new ticket").setMaxLength(200))
                .addStringOption((o) => o.setName("questions").setDescription("Up to 5 questions, separated by |").setMaxLength(300))
                .addStringOption((o) => o.setName("button_emoji").setDescription("Emoji for the button").setMaxLength(100)),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("autoclose")
                .setDescription("Auto-close all inactive tickets.")
                .addIntegerOption((o) => o.setName("hours").setDescription("Hours without a message before closing (0 turns it off)").setMinValue(0).setMaxValue(720).setRequired(true)),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName("dashboard")
                .setDescription("Open the interactive ticket system dashboard"),
        ),
    category: "ticket",

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            return;
        }

        if (
            !interaction.member.permissions.has(
                PermissionFlagsBits.ManageChannels,
            )
        ) {
            logger.warn('Ticket command permission denied', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'ticket'
            });
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the `Manage Channels` permission for this action.' });
        }

        const subcommand = interaction.options.getSubcommand();

        if (subcommand === "dashboard") {
            return ticketConfig.execute(interaction, config, client);
        }

        if (subcommand === "autoclose") {
            const hours = interaction.options.getInteger("hours");
            const guildConfig = await getGuildConfig(client, interaction.guildId);
            guildConfig.ticketAutoCloseHours = hours;
            guildConfig.ticketAutoCloseEnabledAt = new Date().toISOString();
            await setGuildConfig(client, interaction.guildId, guildConfig);
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Auto-Close", hours > 0
                    ? `All open tickets will close after ${hours} hour(s) with no messages from a person. The countdown starts now.`
                    : "Auto-close is turned off.")],
            });
        }

        if (subcommand === "customize") {
            const config = await getGuildConfig(client, interaction.guildId);
            const wanted = interaction.options.getString("panel");
            const id = wanted ? slugifyPanelName(wanted) : DEFAULT_PANEL_ID;
            const isDefault = id === DEFAULT_PANEL_ID;
            const target = isDefault ? config : config?.ticketPanels?.[id];
            if (!target) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'No panel with that name. Create it with `/ticket setup` first.' });
            }
            const panelTitle = interaction.options.getString("panel_title")?.trim();
            const ticketTitle = interaction.options.getString("ticket_title")?.trim();
            const rawQuestions = interaction.options.getString("questions");
            const emoji = interaction.options.getString("button_emoji")?.trim();
            if (emoji && !/^(<a?:\w{2,32}:\d{17,20}>|[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]+)$/u.test(emoji)) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Use a single emoji, or a custom emoji from this server.' });
            }
            if (rawQuestions) {
                const questions = rawQuestions.split('|').map((q) => q.trim()).filter(Boolean);
                if (questions.length > 5 || questions.some((q) => q.length > 45)) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Use up to 5 questions, each 45 characters or fewer.' });
                }
                target[isDefault ? 'ticketQuestions' : 'questions'] = questions;
            }
            if (panelTitle) target[isDefault ? 'ticketPanelTitle' : 'panelTitle'] = panelTitle;
            if (ticketTitle) target.ticketTitle = ticketTitle;
            if (emoji) target[isDefault ? 'ticketButtonEmoji' : 'buttonEmoji'] = emoji;
            await setGuildConfig(client, interaction.guildId, config);
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed("Ticket Panel Updated", "Questions and ticket titles apply to new tickets now. For a new panel title or emoji, repost the panel.")],
            });
        }

        if (subcommand === "multipanel") {
            const config = await getGuildConfig(client, interaction.guildId);
            const available = [];
            if (config?.ticketPanelChannelId) {
                available.push(resolveTicketPanel(config, DEFAULT_PANEL_ID));
            }
            for (const [id, panel] of Object.entries(config?.ticketPanels || {})) {
                available.push(resolveTicketPanel(config, id));
            }

            if (available.length === 0) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Set up at least one ticket panel with `/ticket setup` first.' });
            }

            const wanted = interaction.options.getString("panels");
            let chosen = available;
            if (wanted) {
                chosen = [];
                const unknown = [];
                for (const raw of wanted.split(",")) {
                    const key = raw.trim();
                    if (!key) continue;
                    const slug = slugifyPanelName(key);
                    const match = (config?.ticketPanels?.[slug] && available.find((p) => p.id === slug))
                        || (key.toLowerCase() === DEFAULT_PANEL_ID && available.find((p) => p.id === DEFAULT_PANEL_ID));
                    if (!match) unknown.push(key);
                    else if (!chosen.includes(match)) chosen.push(match);
                }
                if (unknown.length || chosen.length === 0) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: `Unknown panel name(s): ${unknown.join(', ') || wanted}.\nAvailable: ${available.map((p) => p.id === DEFAULT_PANEL_ID ? 'default' : p.name).join(', ')}` });
                }
            }

            if (chosen.length > 25) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'A panel can show at most 25 buttons. Pick fewer panels with the `panels` option.' });
            }

            const panelChannel = interaction.options.getChannel("panel_channel");
            const panelMessage = interaction.options.getString("panel_message");
            const panelColor = normalizePanelColor(interaction.options.getString("panel_color"));
            const rows = [];
            for (let i = 0; i < chosen.length; i += 5) {
                rows.push(new ActionRowBuilder().addComponents(
                    chosen.slice(i, i + 5).map((p) => new ButtonBuilder()
                        .setCustomId(panelCustomId(p.id))
                        .setLabel(p.name.slice(0, 80))
                        .setStyle(normalizePanelStyle(p.buttonStyle))
                        .setEmoji(p.buttonEmoji || '📩')),
                ));
            }

            try {
                await panelChannel.send({
                    embeds: [createEmbed({ title: chosen[0].title || "Support", description: panelMessage, color: panelColor || getColor('info') })],
                    components: rows,
                });
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed("Ticket Panel Sent", `Panel with ${chosen.length} button(s) sent to ${panelChannel}: ${chosen.map((p) => p.name).join(', ')}.`)],
                });
            } catch (error) {
                logger.error('Ticket multipanel error', { error: error.message, guildId: interaction.guildId });
                return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Could not send the panel. Check the bot can send messages in that channel.' });
            }
        }

        if (subcommand === "setup") {
            const existingConfig = await getGuildConfig(client, interaction.guildId);
            const panelName = interaction.options.getString("name")?.trim() || null;
            const hasDefaultPanel = Boolean(existingConfig?.ticketPanelChannelId);
            const isExtraPanel = hasDefaultPanel || Boolean(panelName);
            let extraPanelId = null;

            if (hasDefaultPanel && !panelName) {
                return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: `This server already has a ticket panel (in <#${existingConfig.ticketPanelChannelId}>).\n\nTo add another ticket system, run \`/ticket setup\` again with the \`name\` option (e.g. Reports). Use \`/ticket dashboard\` to edit the first one.` });
            }

            if (isExtraPanel) {
                extraPanelId = slugifyPanelName(panelName);
                const panels = existingConfig.ticketPanels || {};
                if (!extraPanelId || extraPanelId === DEFAULT_PANEL_ID) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Please choose a different panel name (letters and numbers).' });
                }
                if (panels[extraPanelId]) {
                    return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: `A ticket panel named **${panels[extraPanelId].name}** already exists.` });
                }
            }

            const panelChannel =
                interaction.options.getChannel("panel_channel");
            const categoryChannel = interaction.options.getChannel("category");
            const closedCategoryChannel = interaction.options.getChannel("closed_category");
            const staffRole = interaction.options.getRole("staff_role");
const panelMessage = interaction.options.getString("panel_message") || "Click the button below to create a support ticket.";
            const buttonLabel =
                interaction.options.getString("button_label") ||
"Create Ticket";
            const maxTicketsPerUser = interaction.options.getInteger("max_tickets_per_user") || 3;
const dmOnClose = interaction.options.getBoolean("dm_on_close") !== false;
                        const buttonEmoji = interaction.options.getString("button_emoji")?.trim() || '📩';
                        const buttonStyle = interaction.options.getString("button_style") || 'Primary';
                        const panelColor = normalizePanelColor(interaction.options.getString("panel_color"));

            const setupEmbed = createEmbed({ 
                title: isExtraPanel ? (panelName || "Support") : (existingConfig?.ticketPanelTitle || "Support"), 
description: panelMessage,
                            color: panelColor || getColor('info')
            });

            const ticketButton = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(panelCustomId(extraPanelId))
.setLabel(buttonLabel)
                    .setStyle(normalizePanelStyle(buttonStyle))
                    .setEmoji(buttonEmoji),
            );

            try {
                const sentPanel = await panelChannel.send({
                    embeds: [setupEmbed],
                    components: [ticketButton],
                });

                if (client.db && interaction.guildId) {
                    const currentConfig = existingConfig;
                    if (isExtraPanel) {
                        currentConfig.ticketPanels = {
                            ...(currentConfig.ticketPanels || {}),
                            [extraPanelId]: {
                                id: extraPanelId,
                                name: panelName,
                                channelId: panelChannel.id,
                                messageId: sentPanel?.id || null,
                                message: panelMessage,
                                buttonLabel,
                                buttonEmoji,
                                buttonStyle,
                                panelColor,
                                categoryId: categoryChannel ? categoryChannel.id : null,
                                closedCategoryId: closedCategoryChannel ? closedCategoryChannel.id : null,
                                staffRoleId: staffRole ? staffRole.id : null,
                                maxTickets: maxTicketsPerUser,
                                dmOnClose,
                            },
                        };
                    } else {
                    currentConfig.ticketCategoryId = categoryChannel ? categoryChannel.id : null;
                    currentConfig.ticketClosedCategoryId = closedCategoryChannel ? closedCategoryChannel.id : null;
                    currentConfig.ticketStaffRoleId = staffRole ? staffRole.id : null;
                    currentConfig.ticketPanelChannelId = panelChannel.id;
                    currentConfig.ticketPanelMessageId = sentPanel?.id || null;
                    currentConfig.ticketPanelMessage = panelMessage;
                    currentConfig.ticketButtonLabel = buttonLabel;
                    currentConfig.ticketButtonEmoji = buttonEmoji;
                    currentConfig.ticketButtonStyle = buttonStyle;
                    currentConfig.ticketPanelColor = panelColor;
                    currentConfig.maxTicketsPerUser = maxTicketsPerUser;
                    currentConfig.dmOnClose = dmOnClose;
                    }

                    await setGuildConfig(client, interaction.guildId, currentConfig);
                    logger.info('Ticket configuration saved', {
                        guildId: interaction.guildId,
                        categoryId: categoryChannel?.id,
                        closedCategoryId: closedCategoryChannel?.id,
                        staffRoleId: staffRole?.id,
                        maxTickets: maxTicketsPerUser,
                        dmOnClose: dmOnClose,
                    });
                } else {
                    logger.error('Ticket setup: database unavailable, panel sent but configuration was NOT saved', {
                        guildId: interaction.guildId,
                    });
                }

                let successMessage = `The ticket creation panel has been sent to ${panelChannel}.`;
                
                if (categoryChannel) {
                    successMessage += `New tickets will be created in the **${categoryChannel.name}** category.`;
                } else {
                    successMessage += 'New tickets will be created in a new "Tickets" category.';
                }
                
                if (closedCategoryChannel) {
                    successMessage += `Closed tickets will be moved to **${closedCategoryChannel.name}**.`;
                }
                
                if (staffRole) {
                    successMessage += `**${staffRole.name}** role will have access to tickets.`;
                }
                
                successMessage += `\n\n**Max Tickets Per User:** ${maxTicketsPerUser}\n**DM on Close:** ${dmOnClose ? 'Enabled' : 'Disabled'}`;

                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [
                        successEmbed(
                            "Ticket Panel Set Up",
                            successMessage,
                        ),
                    ],
                });

                logger.info('Ticket panel setup completed', {
                    userId: interaction.user.id,
                    userTag: interaction.user.tag,
                    guildId: interaction.guildId,
                    panelChannelId: panelChannel.id,
                    categoryId: categoryChannel?.id,
                    closedCategoryId: closedCategoryChannel?.id,
                    staffRoleId: staffRole?.id,
                    maxTickets: maxTicketsPerUser,
                    dmOnClose: dmOnClose,
                    commandName: 'ticket_setup'
                });

                const logEmbed = createEmbed({
                    title: "Ticket System Setup (Configuration Log)",
                    description: `The ticket panel was set up in ${panelChannel} by ${interaction.user}.`,
                    color: getColor('warning')
                })
                    .addFields(
                        {
                            name: "Panel Channel",
                            value: panelChannel.toString(),
                            inline: true,
                        },
                        {
                            name: "Ticket Category",
                            value: categoryChannel
                                ? categoryChannel.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Closed Category",
                            value: closedCategoryChannel
                                ? closedCategoryChannel.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Staff Role",
                            value: staffRole
                                ? staffRole.toString()
                                : "None specified.",
                            inline: true,
                        },
                        {
                            name: "Max Tickets Per User",
                            value: maxTicketsPerUser.toString(),
                            inline: true,
                        },
                        {
                            name: "DM on Close",
                            value: dmOnClose ? 'Enabled' : 'Disabled',
                            inline: true,
                        },
                        {
                            name: "Moderator",
                            value: `${interaction.user.tag} (${interaction.user.id})`,
                            inline: false,
                        },
                    );

            } catch (error) {
                logger.error('Ticket setup error', {
                    error: error.message,
                    stack: error.stack,
                    userId: interaction.user.id,
                    guildId: interaction.guildId,
                    commandName: 'ticket_setup'
                });
                if (interaction.deferred || interaction.replied) {
                    await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Could not send the ticket panel or save configuration. Check the bot\'s permissions (especially the ability to send messages in the target channel) and database connection.' }).catch(err => {
                        logger.error('Failed to send error reply', {
                            error: err.message,
                            guildId: interaction.guildId
                        });
                    });
                } else {
                    await handleInteractionError(interaction, error, {
                        commandName: 'ticket_setup',
                        source: 'ticket_setup_command'
                    });
                }
            }
        }
    }
};