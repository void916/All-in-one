import assert from 'node:assert/strict';
import test from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import {
    findSuspiciousLink,
    handleAntiRaidJoin,
    handleContentProtection,
    normalizeDomain,
    resetProtectionTrackers,
} from './securityProtectionService.js';

test('normalizes domain input and rejects invalid domains', () => {
    assert.equal(normalizeDomain('HTTPS://Example.COM/path'), 'example.com');
    assert.equal(normalizeDomain('*.Sub.Example.com'), 'sub.example.com');
    assert.equal(normalizeDomain('not a domain'), null);
});

test('flags explicitly blocked domains and their subdomains', () => {
    const config = { enabled: true, blockedDomains: ['example.com'], allowedDomains: [] };
    assert.equal(findSuspiciousLink('visit https://login.example.com/account', config)?.host, 'login.example.com');
});

test('allowlisted domains and official platform links are not flagged', () => {
    const config = {
        enabled: true,
        blockedDomains: ['example.com'],
        allowedDomains: ['trusted.example.com'],
    };
    assert.equal(findSuspiciousLink('https://sub.trusted.example.com', config), null);
    assert.equal(findSuspiciousLink('https://discord.com/channels/1/2', config), null);
});

test('detects platform impersonation domains', () => {
    const hit = findSuspiciousLink('claim your reward at https://discord-gifts.example/login', {
        enabled: true,
        blockedDomains: [],
        allowedDomains: [],
        detectBrandImpersonation: true,
    });
    assert.match(hit?.reason || '', /impersonation/);
});

test('AutoMod removes configured Discord invites and blocked phrases', async () => {
    const cases = [
        ['Join https://discord.gg/example', { autoMod: { enabled: true, blockInvites: true, blockedTerms: [] } }],
        ['that phrase is blocked here', { autoMod: { enabled: true, blockInvites: false, blockedTerms: ['phrase is blocked'] } }],
    ];

    for (const [content, config] of cases) {
        let deleted = false;
        const message = {
            content,
            guild: { id: 'guild-1' },
            channelId: 'channel-1',
            id: 'message-1',
            author: { id: 'user-1' },
            member: { permissions: { has: () => false } },
            delete: async () => { deleted = true; },
        };
        assert.equal(await handleContentProtection(message, {}, config), true);
        assert.equal(deleted, true);
    }
});

test('anti-phishing scans URLs in message embeds', async () => {
    let deleted = false;
    const message = {
        content: '',
        embeds: [{ title: 'Claim reward', url: 'https://discord-reward.example/login' }],
        guild: { id: 'guild-1' },
        channelId: 'channel-1',
        id: 'message-embed',
        author: { id: 'user-1' },
        member: { permissions: { has: () => false } },
        delete: async () => { deleted = true; },
    };

    assert.equal(await handleContentProtection(message, {}, {
        antiPhishing: {
            enabled: true,
            blockedDomains: [],
            allowedDomains: [],
            detectBrandImpersonation: true,
        },
    }), true);
    assert.equal(deleted, true);
});

test('blocked words respect token boundaries', async () => {
    const config = { autoMod: { enabled: true, blockInvites: false, blockedTerms: ['ass'] } };
    let deletions = 0;
    const makeMessage = content => ({
        content,
        guild: { id: 'guild-1' },
        channelId: 'channel-1',
        id: 'message-1',
        author: { id: 'user-1' },
        member: { permissions: { has: () => false } },
        delete: async () => { deletions += 1; },
    });

    assert.equal(await handleContentProtection(makeMessage('class assignment'), {}, config), false);
    assert.equal(await handleContentProtection(makeMessage('that is ass'), {}, config), true);
    assert.equal(deletions, 1);
});

test('content filters exempt members with either moderation permission', async () => {
    for (const exemptPermission of [PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageMessages]) {
        let deleted = false;
        const message = {
            content: 'https://discord.gg/example',
            guild: { id: 'guild-1' },
            channelId: 'channel-1',
            id: 'message-exempt',
            author: { id: 'moderator-1' },
            member: { permissions: { has: permission => permission === exemptPermission } },
            delete: async () => { deleted = true; },
        };

        assert.equal(await handleContentProtection(message, {}, {
            autoMod: { enabled: true, blockInvites: true, blockedTerms: [] },
        }), false);
        assert.equal(deleted, false);
    }
});

test('anti-raid quarantines recent and subsequent joins during a join burst', async () => {
    resetProtectionTrackers();
    const assigned = [];
    const role = { id: 'quarantine-role', editable: true };
    const guild = {
        id: 'guild-raid-test',
        roles: { cache: new Map([[role.id, role]]) },
    };
    const config = {
        antiRaid: {
            enabled: true,
            threshold: 2,
            windowSeconds: 20,
            lockdownSeconds: 60,
            quarantineRoleId: role.id,
            alertChannelId: null,
        },
    };
    const createMember = id => ({
        id,
        guild,
        roles: {
            cache: new Map(),
            add: async assignedRole => assigned.push([id, assignedRole.id]),
        },
    });

    await handleAntiRaidJoin(createMember('join-1'), config);
    await handleAntiRaidJoin(createMember('join-2'), config);
    await handleAntiRaidJoin(createMember('join-3'), config);

    assert.deepEqual(assigned, [
        ['join-1', role.id],
        ['join-2', role.id],
        ['join-3', role.id],
    ]);
    resetProtectionTrackers();
});
