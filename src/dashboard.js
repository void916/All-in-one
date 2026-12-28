import crypto from 'node:crypto';
import express from 'express';
import { ActionRowBuilder, ButtonBuilder, ChannelType, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, setGuildConfig } from './services/config/guildConfig.js';
import { normalizePanelColor, normalizePanelStyle } from './utils/ticket/ticketPanels.js';
import { logger } from './utils/logger.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function attachDashboard(app, client) {
  const secret = process.env.CLIENT_SECRET;
  const clientId = process.env.CLIENT_ID;
  const base = () => (process.env.BASE_URL || `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`).replace(/\/$/, '');
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
  const setCookie = (res, name, value, age) =>
    res.append('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`);
  const cookie = (req, name) => (req.headers.cookie || '').split('; ').find((c) => c.startsWith(name + '='))?.slice(name.length + 1);
  const user = (req) => {
    const [id, exp, mac] = (cookie(req, 'session') || '').split('.');
    if (!secret || !mac || Number(exp) < Date.now()) return null;
    const good = sign(`${id}.${exp}`);
    return mac.length === good.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good)) ? id : null;
  };

  const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Void Monarchy</title><style>:root{color-scheme:dark}body{margin:0 auto;max-width:760px;padding:20px;background:#100a20;color:#ece6fa;font:16px/1.5 system-ui,sans-serif}
h1{border-bottom:2px solid #8b5cf6;padding-bottom:10px}a{color:#c4a7ff}nav a{margin-right:16px}
input,select,textarea{box-sizing:border-box;width:100%;padding:10px;margin:4px 0 14px;background:#1b1233;color:inherit;border:1px solid #43307a;border-radius:8px;font:inherit}
button{padding:12px 18px;margin:0 8px 8px 0;background:#7c3aed;color:#fff;border:0;border-radius:8px;font:inherit}
details{border-bottom:1px solid #322456;padding:8px 0}summary{font-weight:600}li{margin:4px 0}code{color:#c4a7ff}</style>
<h1>👑 Void Monarchy</h1><nav><a href="/">Commands</a><a href="/dashboard">Ticket dashboard</a></nav>${body}`;

  // Read from the running bot on every visit, so it always matches the latest deploy.
  app.get('/', (req, res) => {
    const groups = {};
    for (const command of client.commands.values()) {
      const data = command.data?.toJSON?.();
      if (data) (groups[command.category || 'Other'] ||= []).push(data);
    }
    const subs = (options = [], prefix = '') => options.flatMap((o) =>
      o.type === 2 ? subs(o.options, `${prefix}${o.name} `)
        : o.type === 1 ? [`<li><code>${esc(prefix + o.name)}</code> ${esc(o.description)}</li>`] : []);
    const list = Object.keys(groups).sort().map((g) => `<h2>${esc(g)}</h2>` + groups[g]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => `<details data-s="${esc(`${c.name} ${c.description || ''}`.toLowerCase())}"><summary>/${esc(c.name)}</summary>
<p>${esc(c.description || 'Right-click menu command')}</p><ul>${subs(c.options).join('')}</ul></details>`).join('')).join('');
    res.send(page(`<p>${client.commands.size} commands</p><input id="q" placeholder="Search commands">${list}
<script>q.oninput=()=>document.querySelectorAll('details').forEach(d=>d.hidden=!d.dataset.s.includes(q.value.toLowerCase()))</script>`));
  });

  app.get('/login', (req, res) => {
    if (!secret) return res.send(page('<p>Add <code>CLIENT_SECRET</code> in Railway to turn on login.</p>'));
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(res, 'state', state, 600);
    res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({
      client_id: clientId, response_type: 'code', scope: 'identify', redirect_uri: `${base()}/callback`, state }));
  });

  app.get('/callback', async (req, res) => {
    const { code, state } = req.query;
    if (!secret || !code || !state || state !== cookie(req, 'state')) return res.redirect('/dashboard');
    try {
      const token = await (await fetch('https://discord.com/api/oauth2/token', { method: 'POST', body: new URLSearchParams({
        client_id: clientId, client_secret: secret, grant_type: 'authorization_code', code, redirect_uri: `${base()}/callback` }) })).json();
      const me = await (await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } })).json();
      if (!me.id) throw new Error('Discord login failed');
      const value = `${me.id}.${Date.now() + 86400000}`;
      setCookie(res, 'session', `${value}.${sign(value)}`, 86400);
      res.redirect('/dashboard');
    } catch (error) {
      logger.error('Dashboard login failed:', error);
      res.status(500).send(page('<p>Login failed. Check CLIENT_SECRET and the redirect URL.</p>'));
    }
  });

  async function managed(userId) {
    const list = [];
    for (const guild of client.guilds.cache.values()) {
      const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
      if (member?.permissions.has(PermissionFlagsBits.ManageGuild)) list.push(guild);
    }
    return list;
  }

  app.get('/dashboard', async (req, res) => {
    const id = user(req);
    if (!id) return res.send(page('<p><a href="/login">Log in with Discord</a> to manage tickets.</p>'));
    const guilds = await managed(id);
    const guild = guilds.find((g) => g.id === req.query.server) || guilds[0];
    if (!guild) return res.status(403).send(page('<p>You need the Manage Server permission.</p>'));
    const c = await getGuildConfig(client, guild.id);
    const channels = [...(await guild.channels.fetch()).values()];
    const select = (name, label, items) => `<label>${label}<select name="${name}"><option value="">Not set</option>${items
      .map((x) => `<option value="${x.id}"${x.id === c[name] ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
    const input = (name, label, max) => `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(c[name])}"></label>`;
    res.send(page(`<p>${guilds.map((g) => `<a href="/dashboard?server=${g.id}">${esc(g.name)}</a>`).join(' · ')}</p>
<h2>Tickets for ${esc(guild.name)}</h2>${req.query.msg ? `<p><b>${esc(req.query.msg)}</b></p>` : ''}
<form method="post" action="/dashboard"><input type="hidden" name="server" value="${guild.id}">
${select('ticketPanelChannelId', 'Panel channel', channels.filter((x) => x.type === ChannelType.GuildText))}
${select('ticketCategoryId', 'Ticket category', channels.filter((x) => x.type === ChannelType.GuildCategory))}
${select('ticketStaffRoleId', 'Staff role', [...guild.roles.cache.values()].filter((r) => r.id !== guild.id))}
${input('ticketPanelTitle', 'Panel title', 200)}
<label>Panel message<textarea name="ticketPanelMessage" rows="4" maxlength="2000">${esc(c.ticketPanelMessage)}</textarea></label>
${input('ticketButtonLabel', 'Button text', 80)}${input('ticketButtonEmoji', 'Button emoji', 100)}${input('ticketTitle', 'Title inside each ticket', 200)}
<label>Questions, one per line (up to 5, 45 characters each)<textarea name="questions" rows="5">${esc((c.ticketQuestions || []).join('\n'))}</textarea></label>
<button>Save</button><button name="post" value="1">Save and post panel</button></form>`));
  });

  app.post('/dashboard', express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
    const id = user(req);
    const body = req.body || {};
    const guild = id && (await managed(id)).find((g) => g.id === body.server);
    if (!guild) return res.status(403).send(page('<p>Not allowed. <a href="/login">Log in again</a></p>'));
    let msg = 'Saved';
    try {
      const c = await getGuildConfig(client, guild.id);
      const limits = { ticketPanelChannelId: 25, ticketCategoryId: 25, ticketStaffRoleId: 25, ticketPanelTitle: 200,
        ticketPanelMessage: 2000, ticketButtonLabel: 80, ticketButtonEmoji: 100, ticketTitle: 200 };
      for (const [key, max] of Object.entries(limits)) {
        const value = String(body[key] || '').trim().slice(0, max);
        if (value) c[key] = value; else delete c[key];
      }
      c.ticketQuestions = String(body.questions || '').split('\n').map((q) => q.trim().slice(0, 45)).filter(Boolean).slice(0, 5);
      await setGuildConfig(client, guild.id, c);
      if (body.post) {
        const channel = await guild.channels.fetch(c.ticketPanelChannelId);
        const sent = await channel.send({
          embeds: [new EmbedBuilder().setTitle(c.ticketPanelTitle || 'Support')
            .setDescription(c.ticketPanelMessage || 'Click the button below to create a ticket.')
            .setColor(normalizePanelColor(c.ticketPanelColor) || '#8b5cf6')],
          components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('create_ticket')
            .setLabel(c.ticketButtonLabel || 'Create Ticket').setStyle(normalizePanelStyle(c.ticketButtonStyle))
            .setEmoji(c.ticketButtonEmoji || '📩'))],
        });
        c.ticketPanelMessageId = sent.id;
        await setGuildConfig(client, guild.id, c);
        msg = 'Saved and panel posted';
      }
    } catch (error) {
      logger.error('Dashboard save failed:', error);
      msg = 'Something failed. Check the channel, emoji and bot permissions.';
    }
    res.redirect(`/dashboard?server=${guild.id}&msg=${encodeURIComponent(msg)}`);
  });
}
