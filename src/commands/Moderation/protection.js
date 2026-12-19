import {
    ChannelType,
    PermissionFlagsBits,
    SlashCommandBuilder,
} from 'discord.js';
import { getGuildConfig, patchGuildConfig } from '../../services/config/guildConfig.js';
import {
    getAntiNukeConfig,
    getAntiRaidConfig,
    getAntiPhishingConfig,
    getAutoModConfig,
    normalizeDomain,
} from '../../services/protection/securityProtectionService.js';
import { getAntiSpamConfig } from '../../services/protection/antiSpamService.js';
import { infoEmbed, successEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, TitanBotError } from '../../utils/errorHandler.js';

const ALERT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export default {
    data: new SlashCommandBuilder()
        .setName('protection')
        .setDescription('Configure raid, anti-nuke, phishing, and automod protection')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommandGroup(group =>
            group
                .setName('raid')
                .setDescription('Configure join-raid detection and quarantine')
                .addSubcommand(subcommand =>
                    subcommand
                        .setName('enable')
                        .setDescription('Enable join-raid detection')
                        .addIntegerOption(option => option.setName('threshold').setDescription('Joins before quarantine starts').setMinValue(2).setMaxValue(50).setRequired(true))
                        .addIntegerOption(option => option.setName('window_seconds').setDescription('Time window for the join threshold').setMinValue(5).setMaxValue(120).setRequired(true))
                        .addIntegerOption(option => option.setName('lockdown_seconds').setDescription('How long new joins are quarantined').setMinValue(30).setMaxValue(3600).setRequired(true))
                        .addRoleOption(option => option.setName('quarantine_role').setDescription('Preconfigured restricted role for new joins').setRequired(true))
                        .addChannelOption(option => option.setName('alert_channel').setDescription('Channel for raid alerts').addChannelTypes(...ALERT_CHANNEL_TYPES).setRequired(true)),
                )
                .addSubcommand(subcommand => subcommand.setName('disable').setDescription('Disable join-raid detection'))
                .addSubcommand(subcommand => subcommand.setName('status').setDescription('Show join-raid settings')),
        )
        .addSubcommandGroup(group =>
            group
                .setName('nuke')
                .setDescription('Detect destructive bursts from server members')
                .addSubcommand(subcommand =>
                    subcommand
                        .setName('enable')
                        .setDescription('Enable anti-nuke audit monitoring')
                        .addIntegerOption(option => option.setName('threshold').setDescription('Destructive actions before alerting').setMinValue(2).setMaxValue(20).setRequired(true))
                        .addIntegerOption(option => option.setName('window_seconds').setDescription('Time window for the action threshold').setMinValue(5).setMaxValue(120).setRequired(true))
                        .addChannelOption(option => option.setName('alert_channel').setDescription('Channel for anti-nuke alerts').addChannelTypes(...ALERT_CHANNEL_TYPES).setRequired(true))
                        .addStringOption(option => option.setName('response').setDescription('Alert only, or remove one configured role from the actor').addChoices(
                            { name: 'Alert only (recommended)', value: 'alert' },
                            { name: 'Remove a configured role', value: 'remove_role' },
                        ).setRequired(true))
                        .addRoleOption(option => option.setName('protected_role').setDescription('Role to remove after the threshold (required for remove-role response)')),
                )
                .addSubcommand(subcommand => subcommand.setName('disable').setDescription('Disable anti-nuke monitoring'))
                .addSubcommand(subcommand => subcommand.setName('status').setDescription('Show anti-nuke settings')),
        )
        .addSubcommandGroup(group =>
            group
                .setName('content')
                .setDescription('Configure phishing, invite, and blocked-term filtering')
                .addSubcommand(subcommand =>
                    subcommand
                        .setName('enable')
                        .setDescription('Enable content filtering')
                        .addBooleanOption(option => option.setName('block_invites').setDescription('Delete Discord invite links (default true)'))
                        .addBooleanOption(option => option.setName('detect_impersonation').setDescription('Flag links that impersonate major platforms (default true)')),
                )
                .addSubcommand(subcommand => subcommand.setName('disable').setDescription('Disable content filtering'))
                .addSubcommand(subcommand => subcommand.setName('status').setDescription('Show content-filter settings'))
                .addSubcommand(subcommand =>
                    subcommand
                        .setName('domain')
                        .setDescription('Add or remove a phishing block/allow domain')
                        .addStringOption(option => option.setName('action').setDescription('Domain-list operation').addChoices(
                            { name: 'Block domain', value: 'block' },
                            { name: 'Allow domain', value: 'allow' },
                            { name: 'Unblock domain', value: 'unblock' },
                            { name: 'Remove from allowlist', value: 'disallow' },
                        ).setRequired(true))
                        .addStringOption(option => option.setName('domain').setDescription('Domain only, such as example.com').setMaxLength(253).setRequired(true)),
                )
                .addSubcommand(subcommand =>
                    subcommand
                        .setName('term')
                        .setDescription('Add or remove an AutoMod blocked phrase')
                        .addStringOption(option => option.setName('action').setDescription('Term-list operation').addChoices(
                            { name: 'Block phrase', value: 'add' },
                            { name: 'Allow phrase', value: 'remove' },
                        ).setRequired(true))
                        .addStringOption(option => option.setName('phrase').setDescription('Phrase to block or unblock').setMaxLength(100).setRequired(true)),
                ),
        ),
    category: 'moderation',

    async execute(interaction, config, client) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            throw new TitanBotError(
                'Missing Manage Server permission',
                ErrorTypes.PERMISSION,
                'You need **Manage Server** permission to configure security protection.',
            );
        }

        const deferred = await InteractionHelper.safeDefer(interaction);
        if (!deferred) {
            logger.warn('Protection command defer failed', {
                guildId: interaction.guildId,
                userId: interaction.user.id,
            });
            return;
        }

        const current = await getGuildConfig(client, interaction.guildId);
        const group = interaction.options.getSubcommandGroup();
        const subcommand = interaction.options.getSubcommand();

        if (group === 'raid') return handleRaid(interaction, client, current, subcommand);
        if (group === 'nuke') return handleNuke(interaction, client, current, subcommand);
        if (group === 'content') return handleContent(interaction, client, current, subcommand);
    },
};

async function validateAlertChannel(interaction, channel) {
    const permissions = channel.permissionsFor(interaction.guild.members.me);
    if (!permissions?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
    ])) {
        throw new TitanBotError(
            'Security alert channel permissions missing',
            ErrorTypes.PERMISSION,
            `I need **View Channel**, **Send Messages**, and **Embed Links** in ${channel}.`,
        );
    }
}

async function handleRaid(interaction, client, current, subcommand) {
    const raid = getAntiRaidConfig(current);
    if (subcommand === 'status') {
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed(
                `Anti-Raid is ${raid.enabled ? 'ON' : 'OFF'}`,
                `**Threshold:** ${raid.threshold} joins in ${raid.windowSeconds}s\n**Quarantine duration:** ${raid.lockdownSeconds}s\n**Quarantine role:** ${raid.quarantineRoleId ? `<@&${raid.quarantineRoleId}>` : 'Not set'}\n**Alert channel:** ${raid.alertChannelId ? `<#${raid.alertChannelId}>` : 'Not set'}\nThe quarantine role should be configured to deny access to normal channels.`,
            )],
        });
    }
    if (subcommand === 'disable') {
        await patchGuildConfig(client, interaction.guildId, { antiRaid: { enabled: false } });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Anti-Raid Disabled', 'New joins will no longer be quarantined by join-burst detection.')],
        });
    }

    const quarantineRole = interaction.options.getRole('quarantine_role');
    const alertChannel = interaction.options.getChannel('alert_channel');
    const botMember = interaction.guild.members.me;
    if (quarantineRole.id === interaction.guild.id || quarantineRole.managed
        || quarantineRole.permissions.has(PermissionFlagsBits.Administrator)
        || quarantineRole.permissions.has(PermissionFlagsBits.ManageGuild)
        || quarantineRole.position >= botMember.roles.highest.position) {
        throw new TitanBotError(
            'Invalid quarantine role',
            ErrorTypes.VALIDATION,
            'Choose a normal quarantine role below my highest role. It must not grant Administrator or Manage Server.',
        );
    }
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw new TitanBotError('Bot missing Manage Roles', ErrorTypes.PERMISSION, 'I need **Manage Roles** to assign the quarantine role.');
    }
    await validateAlertChannel(interaction, alertChannel);

    const next = {
        enabled: true,
        threshold: interaction.options.getInteger('threshold'),
        windowSeconds: interaction.options.getInteger('window_seconds'),
        lockdownSeconds: interaction.options.getInteger('lockdown_seconds'),
        quarantineRoleId: quarantineRole.id,
        alertChannelId: alertChannel.id,
    };
    await patchGuildConfig(client, interaction.guildId, { antiRaid: next });
    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Anti-Raid Enabled',
            `${next.threshold} joins in ${next.windowSeconds}s starts quarantine for ${next.lockdownSeconds}s.\nQuarantine role: ${quarantineRole}\nAlerts: ${alertChannel}\nMake sure the quarantine role cannot access normal channels.`,
        )],
    });
}

async function handleNuke(interaction, client, current, subcommand) {
    const nuke = getAntiNukeConfig(current);
    if (subcommand === 'status') {
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed(
                `Anti-Nuke is ${nuke.enabled ? 'ON' : 'OFF'}`,
                `**Threshold:** ${nuke.threshold} actions in ${nuke.windowSeconds}s\n**Response:** ${nuke.response === 'remove_role' ? `Remove ${nuke.protectedRoleId ? `<@&${nuke.protectedRoleId}>` : 'configured role'}` : 'Alert only'}\n**Alert channel:** ${nuke.alertChannelId ? `<#${nuke.alertChannelId}>` : 'Not set'}\nMonitors role/channel deletion and member kicks/bans.`,
            )],
        });
    }
    if (subcommand === 'disable') {
        await patchGuildConfig(client, interaction.guildId, { antiNuke: { enabled: false } });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Anti-Nuke Disabled', 'Destructive audit events are no longer monitored.')],
        });
    }

    const botMember = interaction.guild.members.me;
    if (!botMember.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
        throw new TitanBotError('Bot missing View Audit Log', ErrorTypes.PERMISSION, 'I need **View Audit Log** to identify who performed destructive actions.');
    }
    const alertChannel = interaction.options.getChannel('alert_channel');
    await validateAlertChannel(interaction, alertChannel);

    const response = interaction.options.getString('response');
    const protectedRole = interaction.options.getRole('protected_role');
    if (response === 'remove_role' && !protectedRole) {
        throw new TitanBotError('Protected role required', ErrorTypes.VALIDATION, 'Choose the role to remove when the anti-nuke threshold is reached.');
    }
    if (response === 'remove_role' && (
        protectedRole.id === interaction.guild.id
        || protectedRole.managed
        || protectedRole.position >= botMember.roles.highest.position
        || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)
    )) {
        throw new TitanBotError(
            'Protected role cannot be removed',
            ErrorTypes.PERMISSION,
            'Choose a normal role below my highest role, and make sure I have **Manage Roles**.',
        );
    }

    const next = {
        enabled: true,
        threshold: interaction.options.getInteger('threshold'),
        windowSeconds: interaction.options.getInteger('window_seconds'),
        alertChannelId: alertChannel.id,
        response,
        protectedRoleId: response === 'remove_role' ? protectedRole.id : null,
    };
    await patchGuildConfig(client, interaction.guildId, { antiNuke: next });
    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Anti-Nuke Enabled',
            `${next.threshold} destructive actions in ${next.windowSeconds}s trigger an alert in ${alertChannel}.${response === 'remove_role' ? `\nThe configured role ${protectedRole} will also be removed from the actor.` : '\nResponse is alert-only; no roles will be changed.'}`,
        )],
    });
}

async function handleContent(interaction, client, current, subcommand) {
    const autoMod = getAutoModConfig(current);
    const antiPhishing = getAntiPhishingConfig(current);

    if (subcommand === 'status') {
        const spam = getAntiSpamConfig(current);
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed(
                'Content Protection Status',
                `**Anti-spam:** ${spam.enabled ? 'ON' : 'OFF'}\n**Invite/term AutoMod:** ${autoMod.enabled ? 'ON' : 'OFF'}\n**Anti-phishing:** ${antiPhishing.enabled ? 'ON' : 'OFF'}\n**Invite links:** ${autoMod.blockInvites ? 'Blocked' : 'Allowed'}\n**Blocked domains:** ${antiPhishing.blockedDomains.join(', ') || 'None'}\n**Allowed domains:** ${antiPhishing.allowedDomains.join(', ') || 'None'}\n**Blocked terms:** ${autoMod.blockedTerms.join(', ') || 'None'}\n**Impersonation detection:** ${antiPhishing.detectBrandImpersonation ? 'On' : 'Off'}`,
            )],
        });
    }
    if (subcommand === 'enable') {
        const nextAutoMod = {
            enabled: true,
            blockInvites: interaction.options.getBoolean('block_invites') ?? autoMod.blockInvites,
            blockedTerms: autoMod.blockedTerms,
        };
        const nextAntiPhishing = {
            ...antiPhishing,
            enabled: true,
            detectBrandImpersonation: interaction.options.getBoolean('detect_impersonation') ?? antiPhishing.detectBrandImpersonation,
        };
        await patchGuildConfig(client, interaction.guildId, {
            autoMod: nextAutoMod,
            antiPhishing: nextAntiPhishing,
        });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Content Protection Enabled', 'Configured invite links, blocked phrases, and suspicious platform-impersonation links will be deleted. Review `/protection content status` and allowlist legitimate domains if needed.')],
        });
    }
    if (subcommand === 'disable') {
        await patchGuildConfig(client, interaction.guildId, {
            autoMod: { enabled: false },
            antiPhishing: { enabled: false },
        });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Content Protection Disabled', 'Invite, blocked-term, and phishing-link filtering is off.')],
        });
    }
    if (subcommand === 'domain') {
        const domain = normalizeDomain(interaction.options.getString('domain'));
        if (!domain) {
            throw new TitanBotError('Invalid domain', ErrorTypes.VALIDATION, 'Enter a domain such as `example.com` without a path.');
        }
        const action = interaction.options.getString('action');
        const isBlock = action === 'block' || action === 'unblock';
        const list = isBlock ? antiPhishing.blockedDomains : antiPhishing.allowedDomains;
        const shouldAdd = action === 'block' || action === 'allow';
        const nextList = shouldAdd
            ? [...new Set([...list.map(normalizeDomain).filter(Boolean), domain])]
            : list.filter(item => normalizeDomain(item) !== domain);
        if (nextList.length > 100) {
            throw new TitanBotError('Too many domains', ErrorTypes.VALIDATION, 'Each domain list supports up to 100 entries.');
        }
        await patchGuildConfig(client, interaction.guildId, {
            antiPhishing: {
                [isBlock ? 'blockedDomains' : 'allowedDomains']: nextList,
            },
        });
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Domain List Updated', `${domain} ${shouldAdd ? (isBlock ? 'is now blocked' : 'is now allowlisted') : (isBlock ? 'was unblocked' : 'was removed from the allowlist')}.`)],
        });
    }

    const phrase = interaction.options.getString('phrase').trim().toLowerCase();
    if (!phrase) {
        throw new TitanBotError('Invalid blocked phrase', ErrorTypes.VALIDATION, 'Enter a non-empty phrase.');
    }
    const action = interaction.options.getString('action');
    const terms = autoMod.blockedTerms.filter(term => typeof term === 'string').map(term => term.toLowerCase());
    const blockedTerms = action === 'add'
        ? [...new Set([...terms, phrase])]
        : terms.filter(term => term !== phrase);
    if (blockedTerms.length > 50) {
        throw new TitanBotError('Too many blocked phrases', ErrorTypes.VALIDATION, 'AutoMod supports up to 50 blocked phrases.');
    }
    await patchGuildConfig(client, interaction.guildId, { autoMod: { blockedTerms } });
    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Blocked Phrase List Updated', `${phrase} ${action === 'add' ? 'is now blocked' : 'is no longer blocked'}.`)],
    });
}
