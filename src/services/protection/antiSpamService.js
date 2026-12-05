import { PermissionFlagsBits } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { ModerationService } from '../moderation/moderationService.js';

export const ANTISPAM_DEFAULTS = Object.freeze({
  enabled: false,
  maxMessages: 5,
  intervalSeconds: 5,
  maxDuplicates: 3,
  maxMentions: 5,
  action: 'timeout', // timeout | kick | delete
  timeoutMinutes: 10,
  ignoredChannels: [],
  ignoredRoles: [],
});

const DUPLICATE_WINDOW_MS = 15000;
const ACTION_COOLDOWN_MS = 30000;
const SWEEP_THRESHOLD = 5000;

// key "guildId:userId" -> [{ t, id, channelId, content }]
const recentMessages = new Map();
// key -> timestamp until which no further action/notice is taken
const actedUntil = new Map();

export function getAntiSpamConfig(guildConfig) {
  return { ...ANTISPAM_DEFAULTS, ...(guildConfig?.antiSpam || {}) };
}

function isExempt(message, cfg) {
  const member = message.member;
  if (!member) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)
    || member.permissions.has(PermissionFlagsBits.ManageMessages)) {
    return true;
  }
  if (cfg.ignoredChannels.includes(message.channelId)
    || (message.channel?.parentId && cfg.ignoredChannels.includes(message.channel.parentId))) {
    return true;
  }
  return cfg.ignoredRoles.some((roleId) => member.roles.cache.has(roleId));
}

function sweep(now) {
  if (recentMessages.size <= SWEEP_THRESHOLD && actedUntil.size <= SWEEP_THRESHOLD) return;
  for (const [key, events] of recentMessages) {
    if (!events.length || now - events[events.length - 1].t > DUPLICATE_WINDOW_MS * 4) {
      recentMessages.delete(key);
    }
  }
  for (const [key, until] of actedUntil) {
    if (until < now) actedUntil.delete(key);
  }
}

/** Returns { reason, events } when the message trips a rule, otherwise null. */
export function evaluateMessage(key, message, cfg, now = Date.now()) {
  const windowMs = Math.max(cfg.intervalSeconds * 1000, DUPLICATE_WINDOW_MS);
  const content = (message.content || '').trim().toLowerCase();

  const events = (recentMessages.get(key) || []).filter((e) => now - e.t <= windowMs);
  events.push({ t: now, id: message.id, channelId: message.channelId, content });
  recentMessages.set(key, events);
  sweep(now);

  const mentionCount = message.mentions.users.size + message.mentions.roles.size;
  if (mentionCount >= cfg.maxMentions) {
    return { reason: `mentioning too many users or roles (${mentionCount})`, events: [events[events.length - 1]] };
  }

  const inInterval = events.filter((e) => now - e.t <= cfg.intervalSeconds * 1000);
  if (inInterval.length >= cfg.maxMessages) {
    return { reason: `sending messages too fast (${inInterval.length} in ${cfg.intervalSeconds}s)`, events: inInterval };
  }

  if (content) {
    const duplicates = events.filter((e) => e.content === content && now - e.t <= DUPLICATE_WINDOW_MS);
    if (duplicates.length >= cfg.maxDuplicates) {
      return { reason: `repeating the same message (${duplicates.length}x)`, events: duplicates };
    }
  }

  return null;
}

async function deleteTracked(message, events) {
  const byChannel = new Map();
  for (const e of events) {
    if (!byChannel.has(e.channelId)) byChannel.set(e.channelId, []);
    byChannel.get(e.channelId).push(e.id);
  }
  for (const [channelId, ids] of byChannel) {
    const channel = message.guild.channels.cache.get(channelId);
    if (!channel?.isTextBased?.()) continue;
    try {
      if (ids.length === 1) {
        await channel.messages.delete(ids[0]);
      } else {
        await channel.bulkDelete(ids, true);
      }
    } catch (error) {
      logger.debug(`Anti-spam could not delete messages in ${channelId}: ${error.message}`);
    }
  }
}

/** Returns true when the message was handled as spam. */
export async function handleAntiSpam(message, client, guildConfig) {
  const cfg = getAntiSpamConfig(guildConfig);
  if (!cfg.enabled || isExempt(message, cfg)) return false;

  const key = `${message.guild.id}:${message.author.id}`;
  const hit = evaluateMessage(key, message, cfg);
  if (!hit) return false;

  await deleteTracked(message, hit.events);
  recentMessages.delete(key);

  const now = Date.now();
  if ((actedUntil.get(key) || 0) > now) return true;
  actedUntil.set(key, now + ACTION_COOLDOWN_MS);

  const reason = `Anti-spam: ${hit.reason}`;
  const guild = message.guild;
  const bot = guild.members.me;
  let outcome = 'deleted your messages';

  try {
    if (cfg.action === 'timeout') {
      await ModerationService.timeoutUser({
        guild, member: message.member, moderator: bot,
        durationMs: cfg.timeoutMinutes * 60 * 1000, reason,
      });
      outcome = `timed out for ${cfg.timeoutMinutes} minute(s)`;
    } else if (cfg.action === 'kick') {
      await ModerationService.kickUser({ guild, member: message.member, moderator: bot, reason });
      outcome = 'kicked';
    }
  } catch (error) {
    logger.warn(`Anti-spam action failed for ${message.author.id} in ${guild.id}: ${error.message}`);
    outcome = 'deleted your messages (I could not punish you, check my role position and permissions)';
  }

  try {
    const notice = await message.channel.send({
      content: `${message.author}, you were stopped for ${hit.reason}. I ${outcome}.`,
    });
    setTimeout(() => notice.delete().catch(() => {}), 8000).unref?.();
  } catch {
    // no permission to talk in the channel
  }

  return true;
}
