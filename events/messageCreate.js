const { Events } = require('discord.js');
const { extractEmojis } = require('../lib/emojiUtil');
const { categorizeAttachments, hasGifLink } = require('../lib/mediaUtil');

function countWords(content) {
  if (!content) return 0;
  return content.trim().split(/\s+/).filter(Boolean).length;
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message, db) {
    if (!message.guild) return;      // DM 제외
    if (message.author.bot) return;  // 봇 메시지 제외 (원하면 이 줄 삭제해서 봇도 집계 가능)

    // 통계 수집을 거부한 유저는 아예 저장하지 않음 (/통계수집 명령어로 설정)
    const optedOut = await db.isOptedOut({ guildId: message.guild.id, userId: message.author.id });
    if (optedOut) return;

    const { customEmojis, unicodeEmojis } = extractEmojis(message.content);
    const attachmentTypes = [...message.attachments.values()].map((a) => a.contentType || 'unknown');
    const mediaCounts = categorizeAttachments(attachmentTypes);
    if (hasGifLink(message.content)) mediaCounts.gif += 1;

    let replyToUserId = null;
    if (message.reference?.messageId) {
      try {
        const replied = await message.fetchReference();
        replyToUserId = replied.author.id;
      } catch {
        // 원본 메시지가 이미 삭제됐거나 조회 실패 -> 그냥 null 로 둠
      }
    }

    await db.saveMessage({
      messageId: message.id,
      guildId: message.guild.id,
      channelId: message.channel.id,
      authorId: message.author.id,
      content: message.content || '',
      charCount: (message.content || '').length,
      wordCount: countWords(message.content),
      createdAt: message.createdTimestamp,
      hasAttachment: message.attachments.size > 0,
      attachmentTypes,
      imageCount: mediaCounts.image,
      gifCount: mediaCounts.gif,
      videoCount: mediaCounts.video,
      mentions: [...message.mentions.users.keys()],
      replyToUserId,
      customEmojis,
      unicodeEmojis,
      deleted: false,
      editedCount: 0,
    });
  },
};
