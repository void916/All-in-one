import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { logEvent } from '../loggingService.js';

export const ANTI_PUBLIC_PING_DEFAULTS = Object.freeze({
  enabled: false,
  protectedRoleIds: [],
});

const STAFF_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ModerateMembers,
];

export function getAntiPublicPingConfig(guildConfig) {
  return {
    ...ANTI_PUBLIC_PING_DEFAULTS,
    ...(guildConfig?.antiPublicPing || {}),
  };
}

function isStaffMember(member) {
  if (!member) return false;
  return member.permissions.any(STAFF_PERMISSIONS);
}

function findProtectedPing(message, cfg, guildConfig) {
  if (message.mentions.everyone) {
    return 'everyone/here';
  }

  const configuredIds = new Set([
    ...(cfg.protectedRoleIds || []),
    guildConfig?.modRole,
    guildConfig?.adminRole,
  ].filter(Boolean));

  for (const role of message.mentions.roles.values()) {
    if (configuredIds.has(role.id)
      || role.permissions.any(STAFF_PERMISSIONS)
      || role.name.toLowerCase().includes('staff')
      || role.name.toLowerCase().includes('admin')
      || role.name.toLowerCase().includes('mod')) {
      return role;
    }
  }

  return null;
}

export async function handleAntiPublicPing(message, client, guildConfig) {
  const cfg = getAntiPublicPingConfig(guildConfig);
  if (!cfg.enabled || isStaffMember(message.member)) return false;

  const protectedPing = findProtectedPing(message, cfg, guildConfig);
  if (!protectedPing) return false;

  const pingName = typeof protectedPing === 'string'
    ? `@${protectedPing}`
    : protectedPing.toString();

  try {
    await message.delete();
  } catch (error) {
    logger.warn(`Anti-public-ping could not delete message ${message.id}: ${error.message}`);
  }

  await logEvent({
    client,
    guildId: message.guild.id,
    eventType: 'message.prohibitedping',
    data: {
      title: 'Prohibited public ping',
      description: `A prohibited ping was deleted.`,
      fields: [
        { name: 'User', value: `${message.author} (${message.author.tag})`, inline: true },
        { name: 'Channel', value: `${message.channel}`, inline: true },
        { name: 'Ping', value: pingName, inline: true },
        { name: 'Message', value: message.content.slice(0, 1024) || '*No text*', inline: false },
      ],
      userId: message.author.id,
      channelId: message.channelId,
    },
  });

  logger.info('Anti-public-ping deleted a prohibited mention', {
    guildId: message.guild.id,
    userId: message.author.id,
    channelId: message.channelId,
    ping: pingName,
  });
  return true;
}
