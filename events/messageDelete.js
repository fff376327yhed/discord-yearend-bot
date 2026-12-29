const { Events } = require('discord.js');

module.exports = {
  name: Events.MessageDelete,
  async execute(message, db) {
    if (!message.guild) return;
    await db.markMessageDeleted({ messageId: message.id, guildId: message.guild.id });
  },
};
