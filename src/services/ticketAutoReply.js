import { Events } from 'discord.js';
import { getTicketData } from '../utils/database/tickets.js';
import { logger } from '../utils/logger.js';

// Edit these answers any time. The first match wins, so scams come first.
const FAQS = [
  [/scam/i, 'Sorry that happened. Send screenshots and the username here, and staff will review them.'],
  [/giveaway|\bgw\b|\bi won\b/i, 'Tell us which giveaway you mean, and staff will check it.'],
  [/price|cost|how much/i, 'Please check the carry price list. Tell us what you need and how many.'],
  [/carry|raid|trial|mastery/i, 'Say what you need and how many, then wait for a staff member to claim your ticket.'],
  [/division|\bdiv\b|crew/i, 'Div 1 is 20M–30M, Div 2 is 10M–20M and Div 3 is 2.5M–10M.'],
  [/\bmod\b|moderator|application|apply/i, 'Check the server announcements to see whether applications are open.'],
];
const FALLBACK = 'Thanks! A staff member will help you soon. Add any details or screenshots while you wait.';
const sent = new Map(); // channel + answer -> time, so the bot does not repeat itself

export default {
  name: Events.MessageCreate,
  async execute(message) {
    try {
      if (!message.guild || message.author.bot || !message.content) return;
      const ticket = await getTicketData(message.guild.id, message.channel.id);
      // Quiet when claimed or closed; starts again as soon as staff unclaim.
      if (!ticket || ticket.status !== 'open' || ticket.claimedBy || ticket.userId !== message.author.id) return;
      const answer = FAQS.find(([words]) => words.test(message.content))?.[1] || FALLBACK;
      const key = `${message.channel.id}:${answer}`;
      if (Date.now() - (sent.get(key) || 0) < 10 * 60 * 1000) return;
      sent.set(key, Date.now());
      await message.channel.send({ content: `🤖 ${answer}`, allowedMentions: { parse: [] } });
    } catch (error) {
      logger.warn('Ticket auto-reply failed:', error);
    }
  },
};
