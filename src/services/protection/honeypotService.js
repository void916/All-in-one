import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { ModerationService } from '../moderation/moderationService.js';

export const HONEYPOT_DEFAULTS = Object.freeze({
  enabled: false,
  channelId: null,
  messageId: null,
  action: 'ban', // ban | kick | timeout
  timeoutHours: 24,
});

export function getHoneypotConfig(guildConfig) {
  return { ...HONEYPOT_DEFAULTS, ...(guildConfig?.honeypot || {}) };
}

/** Returns true when the message was posted in the honeypot channel by a non-staff user. */
export async function handleHoneypot(message, client, guildConfig) {
  const cfg = getHoneypotConfig(guildConfig);
  if (!cfg.enabled || !cfg.channelId || message.channelId !== cfg.channelId) return false;

  const member = message.member;
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)
    || member.permissions.has(PermissionFlagsBits.ManageMessages)
    || member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return false;
  }

  const guild = message.guild;
  const bot = guild.members.me;
  const reason = 'Honeypot: posted in the honeypot channel';

  await message.delete().catch(() => {});

  try {
    if (cfg.action === 'ban') {
      // Also removes the last day of their messages (covers spam sent elsewhere).
      await ModerationService.banUser({ guild, user: message.author, moderator: bot, reason, deleteDays: 1 });
    } else if (cfg.action === 'kick') {
      await ModerationService.kickUser({ guild, member, moderator: bot, reason });
    } else {
      await ModerationService.timeoutUser({
        guild, member, moderator: bot, durationMs: cfg.timeoutHours * 60 * 60 * 1000, reason,
      });
    }
    logger.info('Honeypot triggered', { guildId: guild.id, userId: message.author.id, action: cfg.action });
  } catch (error) {
    logger.warn(`Honeypot action failed for ${message.author.id} in ${guild.id}: ${error.message}`);
  }

  return true;
}
