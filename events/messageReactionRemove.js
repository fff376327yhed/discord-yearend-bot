const { Events } = require('discord.js');

module.exports = {
  name: Events.MessageReactionRemove,
  async execute(reaction, user, db) {
    if (user.bot) return;
    if (reaction.partial) {
      try { await reaction.fetch(); } catch { return; }
    }
    const message = reaction.message;
    if (!message.guild) return;

    await db.saveReaction({
      guildId: message.guild.id,
      channelId: message.channel.id,
      messageId: message.id,
      messageAuthorId: message.author?.id ?? null,
      reactorId: user.id,
      emoji: reaction.emoji.id
        ? `<${reaction.emoji.animated ? 'a' : ''}:${reaction.emoji.name}:${reaction.emoji.id}>`
        : reaction.emoji.name,
      action: 'remove',
      at: Date.now(),
    });
  },
};
