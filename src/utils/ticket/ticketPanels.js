export const DEFAULT_PANEL_ID = 'default';
export const MAX_TICKET_PANELS = 10;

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
