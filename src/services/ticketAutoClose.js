import { getGuildConfig } from './config/guildConfig.js';
import { closeTicket } from './ticket.js';
import { db, getFromDb } from '../utils/database/wrapper.js';
import { logger } from '../utils/logger.js';

async function listOpenTickets(guildId) {
  if (!db.initialized) await db.initialize();

  if (db.db?.pool && db.db.isAvailable?.()) {
    const { pgConfig } = await import('../config/database/postgres.js');
    const result = await db.db.pool.query(
      `SELECT data FROM ${pgConfig.tables.tickets} WHERE guild_id = $1 AND data->>'status' = 'open'`,
      [guildId],
    );
    return result.rows.map((row) => row.data).filter(Boolean);
  }

  const tickets = [];
  for (const key of (await db.list?.(`guild:${guildId}:ticket:`)) || []) {
    if (key.endsWith(':counter')) continue;
    const ticket = await getFromDb(key, null);
    if (ticket?.status === 'open') tickets.push(ticket);
  }
  return tickets;
}

let running = false;

export async function checkTicketAutoClose(client) {
  if (running) return;
  running = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      try {
        const config = await getGuildConfig(client, guild.id);
        const hours = Number(config.ticketAutoCloseHours) || 0;
        if (hours <= 0) continue;
        const limit = hours * 3600000;
        const enabledAt = Date.parse(config.ticketAutoCloseEnabledAt) || 0;

        for (const ticket of await listOpenTickets(guild.id)) {
          try {
            const channel = await guild.channels.fetch(ticket.id).catch(() => null);
            if (!channel) continue;
            // Errors here skip the ticket, so it is never closed on missing data.
            const messages = await channel.messages.fetch({ limit: 100 });
            const lastHuman = messages.filter((m) => !m.author.bot)
              .reduce((max, m) => Math.max(max, m.createdTimestamp), 0);
            // Reopening posts a bot message, so count a recent reopen notice too.
            const lastReopen = messages.filter((m) => m.author.id === client.user.id && /reopen/i.test(m.embeds[0]?.title || ''))
              .reduce((max, m) => Math.max(max, m.createdTimestamp), 0);
            const lastActivity = Math.max(lastHuman, lastReopen, Date.parse(ticket.createdAt) || 0, enabledAt);
            if (Date.now() - lastActivity < limit) continue;
            await closeTicket(channel, client.user, `Auto-closed after ${hours} hour(s) of inactivity`);
          } catch (error) {
            logger.warn(`Auto-close failed for ticket ${ticket.id}: ${error.message}`);
          }
        }
      } catch (error) {
        logger.warn(`Auto-close check failed for guild ${guild.id}: ${error.message}`);
      }
    }
  } finally {
    running = false;
  }
}
