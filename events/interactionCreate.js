const { Events } = require('discord.js');
const { REFRESH_BUTTON_ID, handleRefreshButton } = require('../commands/backfillHistory');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction, db) {
    try {
      if (interaction.isChatInputCommand()) {
        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) return;
        await command.execute(interaction, db);
        return;
      }

      if (interaction.isButton() && interaction.customId === REFRESH_BUTTON_ID) {
        await handleRefreshButton(interaction, db);
        return;
      }
    } catch (err) {
      console.error(`[interactionCreate] 처리 중 오류:`, err);
      const payload = { content: '처리 중 오류가 발생했어요. 잠시 후 다시 시도해주세요.', ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  },
};
