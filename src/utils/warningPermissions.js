export const OWNERSHIP_TEAM_ROLE_IDS = [
    '1579241188425211995',
    '1579023870273265714',
    '560813359455010856',
];

export function isOwnershipTeamMember(member) {
    if (member?.roles?.cache?.has) {
        return OWNERSHIP_TEAM_ROLE_IDS.some(roleId => member.roles.cache.has(roleId));
    }

    return Array.isArray(member?.roles)
        && OWNERSHIP_TEAM_ROLE_IDS.some(roleId => member.roles.includes(roleId));
}

export function canRemoveWarning({ actorId, warnedUserId, isOwnershipTeamMember: isOwner }) {
    return Boolean(actorId) && (actorId !== warnedUserId || isOwner === true);
}
