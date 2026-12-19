import { AuditLogEvent, Events } from 'discord.js';
import { handleAntiNukeAction } from '../services/protection/securityProtectionService.js';
import { logger } from '../utils/logger.js';

export default {
    name: Events.GuildBanAdd,
    async execute(ban) {
        try {
            await handleAntiNukeAction(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
        } catch (error) {
            logger.error('Anti-nuke ban event failed', {
                guildId: ban.guild?.id,
                userId: ban.user?.id,
                error: error.message,
            });
        }
    },
};
