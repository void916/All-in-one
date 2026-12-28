export const DEFAULT_PANEL_ID = 'default';

export function slugifyPanelName(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
}

/**
 * Resolve the settings for a ticket panel. The original (legacy) panel lives in the
 * flat ticket* config fields and has id "default"; extra panels live in config.ticketPanels.
 */
export function resolveTicketPanel(config, panelId) {
  const id = panelId || DEFAULT_PANEL_ID;
  const extra = id !== DEFAULT_PANEL_ID ? config?.ticketPanels?.[id] : null;

  if (extra) {
    return {
      id,
      name: extra.name || id,
      title: extra.panelTitle || null,
      ticketTitle: extra.ticketTitle || null,
      questions: extra.questions || [],
      channelId: extra.channelId || null,
      messageId: extra.messageId || null,
      message: extra.message || null,
      buttonLabel: extra.buttonLabel || null,
      buttonEmoji: extra.buttonEmoji || null,
      buttonStyle: extra.buttonStyle || 'Primary',
      panelColor: normalizePanelColor(extra.panelColor),
      categoryId: extra.categoryId || null,
      closedCategoryId: extra.closedCategoryId || null,
      staffRoleId: extra.staffRoleId || null,
      maxTickets: extra.maxTickets ?? 3,
      dmOnClose: extra.dmOnClose !== false,
    };
  }

  return {
    id: DEFAULT_PANEL_ID,
    name: 'Support',
    title: config?.ticketPanelTitle || null,
    ticketTitle: config?.ticketTitle || null,
    questions: config?.ticketQuestions || [],
    channelId: config?.ticketPanelChannelId || null,
    messageId: config?.ticketPanelMessageId || null,
    message: config?.ticketPanelMessage || null,
    buttonLabel: config?.ticketButtonLabel || null,
    buttonEmoji: config?.ticketButtonEmoji || null,
    buttonStyle: config?.ticketButtonStyle || 'Primary',
    panelColor: normalizePanelColor(config?.ticketPanelColor),
    categoryId: config?.ticketCategoryId || null,
    closedCategoryId: config?.ticketClosedCategoryId || null,
    staffRoleId: config?.ticketStaffRoleId || null,
    maxTickets: config?.maxTicketsPerUser ?? 3,
    dmOnClose: config?.dmOnClose !== false,
  };
}

/** Button custom id for a panel's create-ticket button. */
export function panelCustomId(panelId) {
  return !panelId || panelId === DEFAULT_PANEL_ID ? 'create_ticket' : `create_ticket:${panelId}`;
}

export function normalizePanelStyle(value) {
  const style = String(value || 'Primary').toLowerCase();
  const styles = {
    primary: 1,
    secondary: 2,
    success: 3,
    danger: 4,
  };
  return styles[style] ?? styles.primary;
}

export function normalizePanelColor(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const hex = raw.replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return `#${hex.toLowerCase()}`;
}
