import { randomBytes } from 'crypto';

const TTL_MS = 15 * 60 * 1000;
const MAX_PENDING = 500;

// token -> { userId, guildId, channelId, roleId, content, expiresAt }
const pending = new Map();

function prune(now = Date.now()) {
  for (const [token, entry] of pending) {
    if (entry.expiresAt <= now) pending.delete(token);
  }
  while (pending.size > MAX_PENDING) {
    pending.delete(pending.keys().next().value);
  }
}

export function savePendingAnnouncement(entry) {
  prune();
  const token = randomBytes(6).toString('hex');
  pending.set(token, { ...entry, expiresAt: Date.now() + TTL_MS });
  return token;
}

export function getPendingAnnouncement(token) {
  prune();
  return pending.get(token) || null;
}

export function deletePendingAnnouncement(token) {
  pending.delete(token);
}
