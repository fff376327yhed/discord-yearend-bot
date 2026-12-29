const { Events } = require('discord.js');

module.exports = {
  name: Events.MessageUpdate,
  async execute(oldMessage, newMessage, db) {
    if (!newMessage.guild) return;
    if (newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return; // 임베드 로딩 등으로 인한 가짜 update 무시

    await db.markMessageEdited({
      messageId: newMessage.id,
      guildId: newMessage.guild.id,
      newContent: newMessage.content || '',
      editedAt: Date.now(),
    });
  },
};
