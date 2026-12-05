import createTicketHandler from '../../../handlers/ticketButtons.js';

// Dropdown ticket panel: the chosen option value is the panel id; opening the
// ticket form is the same flow as clicking a panel's button.
export default {
    name: 'ticket_panel_select',

    async execute(interaction, client) {
        const panelId = interaction.values?.[0];
        return createTicketHandler.execute(interaction, client, panelId ? [panelId] : []);
    },
};
