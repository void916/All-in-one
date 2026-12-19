import { AuditLogEvent, PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { createEmbed } from '../../utils/embeds.js';
import { getGuildConfig } from '../config/guildConfig.js';

export const ANTI_RAID_DEFAULTS = Object.freeze({
    enabled: false,
    threshold: 8,
    windowSeconds: 20,
    lockdownSeconds: 300,
    quarantineRoleId: null,
    alertChannelId: null,
});

export const ANTI_NUKE_DEFAULTS = Object.freeze({
    enabled: false,
    threshold: 3,
    windowSeconds: 10,
    alertChannelId: null,
    response: 'alert',
    protectedRoleId: null,
});

export const AUTO_MOD_DEFAULTS = Object.freeze({
    enabled: false,
    blockInvites: true,
    blockedTerms: [],
});

export const ANTI_PHISHING_DEFAULTS = Object.freeze({
    enabled: false,
    blockedDomains: [],
    allowedDomains: [],
    detectBrandImpersonation: true,
});

const raidJoins = new Map();
const raidLockdownUntil = new Map();
const nukeActions = new Map();
const nukeResponseUntil = new Map();

const PLATFORM_DOMAINS = {
    discord: ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.gift', 'discord.new', 'discord.store', 'discord.design', 'discord.tools'],
    steam: ['steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamcontent.com', 'steam-chat.com', 'steamgames.com', 'steamusercontent.com', 'steam.tv'],
    roblox: ['roblox.com', 'roblox.cn', 'rbxcdn.com', 'robloxcdn.com', 'robloxdev.com'],
    twitch: ['twitch.tv', 'twitchcdn.net', 'ttvnw.net', 'jtvnw.net'],
    epicgames: ['epicgames.com', 'unrealengine.com'],
};

const URL_PATTERN = /https?:\/\/[^\s<>()]+|(?:www\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(?:\/[^\s<>()]*)?/gi;
const DISCORD_INVITE_PATTERN = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)[a-z0-9-]+/i;
const SECURITY_EXEMPT_PERMISSIONS = [
    PermissionFlagsBits.Administrator,
    PermissionFlagsBits.ManageMessages,
];

function pruneNukeTrackers(now) {
    if (nukeActions.size <= 1000 && nukeResponseUntil.size <= 1000) return;
    for (const [key, actions] of nukeActions) {
        if (!actions.length || now - actions[actions.length - 1].timestamp > 10 * 60_000) {
            nukeActions.delete(key);
        }
    }
    for (const [key, until] of nukeResponseUntil) {
        if (until <= now) nukeResponseUntil.delete(key);
    }
}

export function getAntiRaidConfig(guildConfig) {
    return { ...ANTI_RAID_DEFAULTS, ...(guildConfig?.antiRaid || {}) };
}

export function getAntiNukeConfig(guildConfig) {
    return { ...ANTI_NUKE_DEFAULTS, ...(guildConfig?.antiNuke || {}) };
}

export function getAutoModConfig(guildConfig) {
    const config = { ...AUTO_MOD_DEFAULTS, ...(guildConfig?.autoMod || {}) };
    config.blockedTerms = Array.isArray(config.blockedTerms) ? config.blockedTerms : [];
    return config;
}

export function getAntiPhishingConfig(guildConfig) {
    const config = { ...ANTI_PHISHING_DEFAULTS, ...(guildConfig?.antiPhishing || {}) };
    config.blockedDomains = Array.isArray(config.blockedDomains) ? config.blockedDomains : [];
    config.allowedDomains = Array.isArray(config.allowedDomains) ? config.allowedDomains : [];
    return config;
}

function isDomainOrSubdomain(host, domain) {
    const normalizedDomain = normalizeDomain(domain);
    return Boolean(normalizedDomain && (host === normalizedDomain || host.endsWith(`.${normalizedDomain}`)));
}

export function normalizeDomain(input) {
    const value = String(input || '').trim().toLowerCase();
    if (!value || value.length > 253) return null;

    let host = value.replace(/^\*\./, '');
    try {
        if (host.includes('://')) host = new URL(host).hostname;
        else host = host.split('/')[0].split(':')[0];
    } catch {
        return null;
    }

    host = host.replace(/\.$/, '');
    if (!host || host.length > 253 || !host.includes('.')) return null;
    if (host.split('.').some(label => !label || label.length > 63 || !/^[a-z0-9-]+$/.test(label) || label.startsWith('-') || label.endsWith('-'))) {
        return null;
    }
    return host;
}

function extractUrls(content) {
    return [...String(content || '').matchAll(URL_PATTERN)]
        .map(match => match[0].replace(/[.,!?;:]+$/, ''))
        .map(value => {
            try {
                return new URL(value.startsWith('www.') ? `https://${value}` : value.includes('://') ? value : `https://${value}`);
            } catch {
                return null;
            }
        })
        .filter(Boolean);
}

function isTrustedPlatformHost(host, roots) {
    return roots.some(root => host === root || host.endsWith(`.${root}`));
}

export function findSuspiciousLink(content, phishingConfig) {
    const cfg = { ...ANTI_PHISHING_DEFAULTS, ...(phishingConfig || {}) };
    const blockedDomains = (cfg.blockedDomains || []).map(normalizeDomain).filter(Boolean);
    const allowedDomains = (cfg.allowedDomains || []).map(normalizeDomain).filter(Boolean);

    for (const url of extractUrls(content)) {
        const host = url.hostname.toLowerCase().replace(/\.$/, '');
        if (allowedDomains.some(domain => isDomainOrSubdomain(host, domain))) continue;

        const blockedDomain = blockedDomains.find(domain => isDomainOrSubdomain(host, domain));
        if (blockedDomain) return { url: url.href, host, reason: `blocked domain ${blockedDomain}` };

        if (cfg.detectBrandImpersonation && url.username) {
            return { url: url.href, host, reason: 'URL contains deceptive username information' };
        }

        if (cfg.detectBrandImpersonation) {
            for (const [brand, roots] of Object.entries(PLATFORM_DOMAINS)) {
                if (host.includes(brand) && !isTrustedPlatformHost(host, roots)) {
                    return { url: url.href, host, reason: `possible ${brand} impersonation domain` };
                }
            }
        }
    }

    return null;
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsBlockedTerm(content, term) {
    const escaped = escapeRegex(term.trim());
    if (!escaped) return false;
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'iu').test(content);
}

function getExemptMember(message) {
    return !message.member?.permissions?.has || SECURITY_EXEMPT_PERMISSIONS.some(permission =>
        message.member.permissions.has(permission)
    );
}

function getMessageText(message) {
    const parts = [message.content || ''];
    for (const embed of message.embeds || []) {
        parts.push(
            embed.url,
            embed.title,
            embed.description,
            ...(embed.fields || []).flatMap(field => [field.name, field.value]),
        );
    }
    return parts.filter(Boolean).join('\n');
}

export async function handleContentProtection(message, client, guildConfig) {
    const autoMod = getAutoModConfig(guildConfig);
    const antiPhishing = getAntiPhishingConfig(guildConfig);
    if ((!autoMod.enabled && !antiPhishing.enabled) || getExemptMember(message)) return false;

    const content = getMessageText(message);
    let reason = null;

    if (autoMod.enabled && autoMod.blockInvites && DISCORD_INVITE_PATTERN.test(content)) {
        reason = 'posting a Discord invite link';
    }

    if (!reason && autoMod.enabled && Array.isArray(autoMod.blockedTerms)) {
        const normalizedContent = content.toLowerCase();
        const blockedTerm = autoMod.blockedTerms
            .filter(term => typeof term === 'string' && term.trim())
            .find(term => containsBlockedTerm(normalizedContent, term.toLowerCase()));
        if (blockedTerm) reason = `using a blocked term: ${blockedTerm}`;
    }

    const suspiciousLink = antiPhishing.enabled
        ? findSuspiciousLink(content, antiPhishing)
        : null;
    if (!reason && suspiciousLink) reason = `${suspiciousLink.reason} (${suspiciousLink.host})`;
    if (!reason) return false;

    await message.delete().catch(error => {
        logger.warn('Security filter could not delete a flagged message', {
            guildId: message.guild.id,
            channelId: message.channelId,
            messageId: message.id,
            error: error.message,
        });
    });

    logger.warn('Security filter removed a message', {
        guildId: message.guild.id,
        channelId: message.channelId,
        userId: message.author.id,
        reason,
    });

    return true;
}

async function sendSecurityAlert(guild, channelId, title, description) {
    if (!channelId) return false;
    const channel = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased?.()) {
        logger.warn('Security alert channel is unavailable', { guildId: guild.id, channelId });
        return false;
    }

    const botMember = guild.members.me;
    if (!botMember) {
        logger.warn('Could not resolve bot member for security alert', { guildId: guild.id, channelId });
        return false;
    }
    const permissions = channel.permissionsFor(botMember);
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        logger.warn('Missing permissions to send security alert', { guildId: guild.id, channelId });
        return false;
    }

    try {
        await channel.send({
            embeds: [createEmbed({ title, description, color: 'error' })],
            allowedMentions: { parse: [] },
        });
        return true;
    } catch (error) {
        logger.warn('Failed to send security alert', {
            guildId: guild.id,
            channelId,
            error: error.message,
        });
        return false;
    }
}

export async function handleAntiRaidJoin(member, guildConfig) {
    const cfg = getAntiRaidConfig(guildConfig);
    if (!cfg.enabled) return false;

    const now = Date.now();
    const windowMs = Math.max(5, Number(cfg.windowSeconds) || ANTI_RAID_DEFAULTS.windowSeconds) * 1000;
    const activeUntil = raidLockdownUntil.get(member.guild.id) || 0;
    const threshold = Math.max(2, Number(cfg.threshold) || ANTI_RAID_DEFAULTS.threshold);
    let lockdown = activeUntil > now;
    const joins = lockdown
        ? []
        : (raidJoins.get(member.guild.id) || []).filter(event => now - event.timestamp < windowMs);

    if (!lockdown) {
        joins.push({ timestamp: now, member });
        raidJoins.set(member.guild.id, joins);
    }
    let newlyTriggered = false;
    if (!lockdown && joins.length >= threshold) {
        const lockdownMs = Math.max(30, Number(cfg.lockdownSeconds) || ANTI_RAID_DEFAULTS.lockdownSeconds) * 1000;
        raidLockdownUntil.set(member.guild.id, now + lockdownMs);
        raidJoins.set(member.guild.id, []);
        lockdown = true;
        newlyTriggered = true;
        await sendSecurityAlert(
            member.guild,
            cfg.alertChannelId,
            'Possible Join Raid Detected',
            `${joins.length} members joined within ${cfg.windowSeconds} seconds. Recent joiners are being assigned <@&${cfg.quarantineRoleId}>. Remove this restricted role manually when the server is safe.`,
        );
        logger.warn('Anti-raid join threshold reached', {
            guildId: member.guild.id,
            count: joins.length,
            threshold,
        });
    }

    if (!lockdown) return false;

    const quarantineRole = cfg.quarantineRoleId
        ? member.guild.roles.cache.get(cfg.quarantineRoleId)
        : null;
    if (!quarantineRole || !quarantineRole.editable) {
        logger.error('Anti-raid quarantine role is missing or not assignable', {
            guildId: member.guild.id,
            roleId: cfg.quarantineRoleId,
        });
        return true;
    }

    const membersToQuarantine = newlyTriggered
        ? joins.map(event => event.member)
        : [member];
    for (const joiningMember of membersToQuarantine) {
        if (joiningMember.roles.cache.has(quarantineRole.id)) continue;
        try {
            await joiningMember.roles.add(quarantineRole, 'Anti-raid join-burst quarantine');
        } catch (error) {
            logger.warn('Anti-raid could not assign quarantine role', {
                guildId: joiningMember.guild.id,
                userId: joiningMember.id,
                roleId: quarantineRole.id,
                error: error.message,
            });
        }
    }
    return true;
}

function getAuditActionName(type) {
    if (type === AuditLogEvent.ChannelDelete) return 'channel deletions';
    if (type === AuditLogEvent.RoleDelete) return 'role deletions';
    if (type === AuditLogEvent.MemberBanAdd) return 'member bans';
    if (type === AuditLogEvent.MemberKick) return 'member kicks';
    return 'destructive actions';
}

async function findAuditActor(guild, type, targetId) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const logs = await guild.fetchAuditLogs({ type, limit: 6 });
        const now = Date.now();
        const entry = logs.entries.find(item =>
            item.target?.id === targetId
            && now - item.createdTimestamp >= 0
            && now - item.createdTimestamp <= 20_000
        );
        if (entry) return entry;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 500));
    }
    return null;
}

async function applyNukeResponse(guild, actorId, cfg) {
    if (cfg.response !== 'remove_role' || !cfg.protectedRoleId || actorId === guild.ownerId) return false;
    const [actor, role] = await Promise.all([
        guild.members.fetch(actorId).catch(() => null),
        Promise.resolve(guild.roles.cache.get(cfg.protectedRoleId) || null),
    ]);
    if (!actor || !role || role.managed || !role.editable || !actor.roles.cache.has(role.id)) return false;
    await actor.roles.remove(role, 'Anti-nuke response after destructive action threshold');
    return true;
}

export async function handleAntiNukeAction(guild, type, targetId) {
    let guildConfig;
    try {
        guildConfig = await getGuildConfig(guild.client, guild.id);
    } catch (error) {
        logger.warn('Anti-nuke could not load guild configuration', {
            guildId: guild.id,
            error: error.message,
        });
        return false;
    }

    const cfg = getAntiNukeConfig(guildConfig);
    if (!cfg.enabled) return false;

    let entry;
    try {
        entry = await findAuditActor(guild, type, targetId);
    } catch (error) {
        logger.warn('Anti-nuke could not read audit logs; check View Audit Log permission', {
            guildId: guild.id,
            action: type,
            error: error.message,
        });
        return false;
    }
    if (!entry?.executorId || entry.executorId === guild.client.user.id || entry.executorId === guild.ownerId) return false;

    const now = Date.now();
    pruneNukeTrackers(now);
    const key = `${guild.id}:${entry.executorId}`;
    const windowMs = Math.max(5, Number(cfg.windowSeconds) || ANTI_NUKE_DEFAULTS.windowSeconds) * 1000;
    const events = (nukeActions.get(key) || []).filter(event => now - event.timestamp < windowMs);
    events.push({ timestamp: now, type });
    nukeActions.set(key, events);

    const threshold = Math.max(2, Number(cfg.threshold) || ANTI_NUKE_DEFAULTS.threshold);
    const cooldownUntil = nukeResponseUntil.get(key) || 0;
    if (events.length < threshold || cooldownUntil > now) return false;
    nukeResponseUntil.set(key, now + 5 * 60_000);

    let response = cfg.response === 'remove_role'
        ? 'The configured role could not be removed from the actor.'
        : 'No roles were changed (alert-only response).';
    try {
        if (await applyNukeResponse(guild, entry.executorId, cfg)) {
            response = `Removed configured role <@&${cfg.protectedRoleId}> from <@${entry.executorId}>.`;
        }
    } catch (error) {
        logger.error('Anti-nuke failed to remove the configured role', {
            guildId: guild.id,
            actorId: entry.executorId,
            roleId: cfg.protectedRoleId,
            error: error.message,
        });
        response = 'The configured role could not be removed; check bot role hierarchy and Manage Roles permission.';
    }

    const description = `<@${entry.executorId}> performed ${events.length} ${getAuditActionName(type)} within ${cfg.windowSeconds} seconds.\n${response}`;
    await sendSecurityAlert(guild, cfg.alertChannelId, 'Anti-Nuke Threshold Triggered', description);
    logger.error('Anti-nuke threshold reached', {
        guildId: guild.id,
        actorId: entry.executorId,
        actions: events.length,
        response,
    });
    return true;
}

export function resetProtectionTrackers() {
    raidJoins.clear();
    raidLockdownUntil.clear();
    nukeActions.clear();
    nukeResponseUntil.clear();
}
