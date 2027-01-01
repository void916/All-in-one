// src/commands/Tools/embed.js, discord.js v14: /embed [colour] [channel]
import {
  SlashCommandBuilder, EmbedBuilder, ModalBuilder, TextInputBuilder,
  TextInputStyle, ActionRowBuilder, PermissionFlagsBits, ChannelType, MessageFlags,
} from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Send a message as an embed')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false)
    .addStringOption(o => o.setName('colour').setDescription('Hex colour, e.g. #ff8800'))
    .addChannelOption(o => o.setName('channel').setDescription('Where to send it')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),

  async execute(interaction) {
    const hex = (interaction.options.getString('colour') ?? '#5865F2').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(hex)) {
      return interaction.reply({ content: 'Use a hex colour like #ff8800.', flags: MessageFlags.Ephemeral });
    }
    const channel = interaction.options.getChannel('channel') ?? interaction.channel;

    // Stop people posting in channels they can't write in themselves
    if (!channel.permissionsFor(interaction.member).has(PermissionFlagsBits.SendMessages)) {
      return interaction.reply({ content: 'You can’t send messages there.', flags: MessageFlags.Ephemeral });
    }

    const modalId = `embed-${interaction.id}`;
    const titleInput = new TextInputBuilder()
      .setCustomId('title').setLabel('Title (optional)')
      .setStyle(TextInputStyle.Short).setMaxLength(256).setRequired(false);
    const input = new TextInputBuilder()
      .setCustomId('text').setLabel('Message')
      .setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(true);
    await interaction.showModal(new ModalBuilder().setCustomId(modalId).setTitle('New embed')
      .addComponents(
        new ActionRowBuilder().addComponents(titleInput),
        new ActionRowBuilder().addComponents(input)));

    const submit = await interaction
      .awaitModalSubmit({ time: 15 * 60_000, filter: i => i.customId === modalId })
      .catch(() => null);
    if (!submit) return;
    await submit.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      let text = submit.fields.getTextInputValue('text');

      // Convert @Role, #channel and :emoji: everywhere except inside code
      const roles = [...(await interaction.guild.roles.fetch()).values()]
        .filter(r => r.id !== interaction.guild.id) // skip @everyone
        .sort((a, b) => b.name.length - a.name.length);
      const channels = [...(await interaction.guild.channels.fetch()).values()]
        .filter(Boolean)
        .sort((a, b) => b.name.length - a.name.length);
      const emojis = await interaction.guild.emojis.fetch();

      const convert = part => {
        for (const r of roles) part = part.replaceAll(`@${r.name}`, `<@&${r.id}>`);
        for (const c of channels) part = part.replaceAll(`#${c.name}`, `<#${c.id}>`);
        return part.replace(/(?<!<a?):(\w+):(?!\d+>)/g, (match, name) =>
          emojis.find(e => e.name === name)?.toString() ?? match);
      };

      // Odd-numbered pieces are code, so leave them untouched
      text = text.split(/(```[\s\S]*?```|`[^`\n]+`)/)
        .map((part, i) => (i % 2 ? part : convert(part)))
        .join('');

      const embed = new EmbedBuilder().setColor(parseInt(hex, 16)).setDescription(text.slice(0, 4096));
      const title = submit.fields.getTextInputValue('title').trim();
      if (title) embed.setTitle(title);

      await channel.send({
        embeds: [embed],
        allowedMentions: { parse: [] }, // never notify anyone
      });
      await submit.editReply('Sent.');
    } catch (err) {
      console.error(err);
      await submit.editReply('Couldn’t send it. Check I have View Channel, Send Messages and Embed Links there.');
    }
  },
};
