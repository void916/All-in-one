import assert from 'node:assert/strict';
import test from 'node:test';
import {
    canRemoveWarning,
    isOwnershipTeamMember,
    OWNERSHIP_TEAM_ROLE_IDS,
} from './warningPermissions.js';

test('warning recipient cannot remove their own warning', () => {
    assert.equal(canRemoveWarning({
        actorId: 'moderator-1',
        warnedUserId: 'moderator-1',
        isOwnershipTeamMember: false,
    }), false);
});

test('Ownership Team can remove a member warning even when the member is the actor', () => {
    assert.equal(canRemoveWarning({
        actorId: 'moderator-1',
        warnedUserId: 'moderator-1',
        isOwnershipTeamMember: true,
    }), true);
});

test('a different moderator may remove a warning for another member', () => {
    assert.equal(canRemoveWarning({
        actorId: 'moderator-2',
        warnedUserId: 'moderator-1',
        isOwnershipTeamMember: false,
    }), true);
});

test('Ownership Team role is recognized from cached and raw role lists', () => {
    assert.equal(isOwnershipTeamMember({
        roles: { cache: { has: roleId => OWNERSHIP_TEAM_ROLE_IDS.includes(roleId) } },
    }), true);
    for (const roleId of OWNERSHIP_TEAM_ROLE_IDS) {
        assert.equal(isOwnershipTeamMember({ roles: [roleId] }), true);
    }
    assert.equal(isOwnershipTeamMember({ roles: [] }), false);
});
