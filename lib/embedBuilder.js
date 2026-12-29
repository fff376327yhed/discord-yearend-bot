const { EmbedBuilder } = require('discord.js');

function fmt(n) {
  return Number(n || 0).toLocaleString('ko-KR');
}

function truncate(text, max = 80) {
  if (!text) return '(내용 없음 — 사진/GIF만 있는 메시지일 수 있음)';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * @param {object} report  lib/stats.js 의 buildReport() 결과
 * @param {import('discord.js').Guild} guild  채널/유저 이름 해석용
 * @param {{ label: string }} period  예: { label: '2026년' } 또는 { label: '2026년 11월' }
 */
function buildReportEmbed(report, guild, period, targetUser) {
  const channelName = (id) => guild.channels.cache.get(id)?.name ?? `알 수 없는 채널(${id})`;
  const userName = (id) => guild.members.cache.get(id)?.displayName ?? `알 수 없는 유저(${id})`;

  const titleSuffix = report.title ? ` ${report.title.emoji} ${report.title.label}` : '';

  const embed = new EmbedBuilder()
    .setTitle(`📊 ${targetUser.displayName}님의 ${period.label} 연말정산${titleSuffix}`)
    .setColor(0x5865f2)
    .setThumbnail(targetUser.displayAvatarURL())
    .addFields(
      {
        name: '💬 활동량',
        value: [
          `총 메시지 **${fmt(report.totalMessages)}개**`,
          `총 글자수 **${fmt(report.totalChars)}자**`,
          `활동한 날 **${fmt(report.activeDays)}일** (활동한 날 평균 ${fmt(report.avgPerActiveDay)}개/일)`,
          `최장 연속 출석 **${fmt(report.longestStreakDays)}일**`,
          report.firstActiveDate ? `첫 활동일 ${report.firstActiveDate} ~ 최근 활동일 ${report.lastActiveDate}` : null,
        ].filter(Boolean).join('\n'),
        inline: false,
      },
      {
        name: '📷 미디어',
        value: (report.totalImages + report.totalGifs + report.totalVideos) > 0
          ? [
            `사진 **${fmt(report.totalImages)}장**`,
            `GIF **${fmt(report.totalGifs)}개**`,
            `영상 **${fmt(report.totalVideos)}개**`,
          ].join(' · ')
          : '사진/GIF/영상 전송 기록 없음',
        inline: false,
      },
      {
        name: '🗓️ 패턴',
        value: [
          report.mostActiveDow ? `가장 활발한 요일: **${report.mostActiveDow}요일**` : '요일 데이터 없음',
          report.mostActiveHourBucket ? `가장 활발한 시간대: **${report.mostActiveHourBucket[0]}**` : '시간대 데이터 없음',
        ].join('\n'),
        inline: false,
      },
      {
        name: '📍 채널',
        value: report.topChannels.length
          ? report.topChannels.map(([id, c], i) => `${i + 1}. #${channelName(id)} — ${fmt(c)}회`).join('\n')
          : '메시지 채널 데이터 없음',
        inline: true,
      },
      {
        name: '🎙️ 음성채팅',
        value: report.totalVoiceMinutes
          ? [
            `총 **${fmt(report.totalVoiceMinutes)}분**`,
            report.topVoiceChannel ? `최다 접속: #${channelName(report.topVoiceChannel[0])}` : null,
          ].filter(Boolean).join('\n')
          : '음성채팅 기록 없음',
        inline: true,
      },
      {
        name: '🤝 최다 대화 상대',
        value: report.topBuddies.length
          ? report.topBuddies.map(([id, c], i) => `${i + 1}. ${userName(id)} — ${fmt(c)}회`).join('\n')
          : '멘션/답장 데이터 없음',
        inline: true,
      },
      {
        name: '😀 최애 이모지',
        value: report.topEmojis.length
          ? report.topEmojis.map(([emoji, c], i) => `${i + 1}. ${emoji} — ${fmt(c)}회`).join('\n')
          : '이모지 사용 기록 없음',
        inline: true,
      },
      {
        name: '🔤 많이 쓴 단어',
        value: report.topWords.length
          ? report.topWords.map(([w, c], i) => `${i + 1}. ${w} (${fmt(c)}회)`).join('\n')
          : '단어 데이터 없음',
        inline: false,
      },
      {
        name: '🔥 최다 반응 받은 메시지',
        value: report.topReactedMessage
          ? `#${channelName(report.topReactedMessage.channelId)}에서 "${truncate(report.topReactedMessage.content)}" — 리액션 **${fmt(report.topReactedMessage.reactionCount)}개**`
          : '리액션 받은 기록 없음',
        inline: false,
      },
      {
        name: '🏆 서버 내 순위',
        value: report.rank
          ? `서버 전체 메시지 중 **${report.guildSharePercent}%**를 차지, 활동량 **${fmt(report.rank)}위** / ${fmt(report.totalRankedUsers)}명`
          : '순위 데이터 없음',
        inline: false,
      },
    )
    .setFooter({ text: '단어/이모지 집계는 삭제된 메시지를 제외한 결과입니다.' })
    .setTimestamp();

  return embed;
}

/**
 * @param {object} serverReport  lib/stats.js 의 buildServerReport() 결과
 * @param {import('discord.js').Guild} guild
 * @param {{ label: string }} period
 */
function buildServerReportEmbed(serverReport, guild, period) {
  const channelName = (id) => guild.channels.cache.get(id)?.name ?? `알 수 없는 채널(${id})`;
  const userName = (id) => guild.members.cache.get(id)?.displayName ?? `알 수 없는 유저(${id})`;

  const embed = new EmbedBuilder()
    .setTitle(`📊 ${guild.name} 서버 전체 ${period.label} 연말정산`)
    .setColor(0x57f287)
    .setThumbnail(guild.iconURL() || null)
    .addFields(
      {
        name: '💬 서버 활동량',
        value: [
          `총 메시지 **${fmt(serverReport.totalMessages)}개**`,
          `총 글자수 **${fmt(serverReport.totalChars)}자**`,
          `활동한 멤버 **${fmt(serverReport.totalActiveUsers)}명**`,
        ].join('\n'),
        inline: false,
      },
      {
        name: '📷 미디어',
        value: (serverReport.totalImages + serverReport.totalGifs + serverReport.totalVideos) > 0
          ? `사진 **${fmt(serverReport.totalImages)}장** · GIF **${fmt(serverReport.totalGifs)}개**  · 영상 **${fmt(serverReport.totalVideos)}개**`
          : '사진/GIF/영상 전송 기록 없음',
        inline: false,
      },
      {
        name: '🗓️ 패턴',
        value: [
          serverReport.mostActiveDow ? `가장 활발한 요일: **${serverReport.mostActiveDow}요일**` : '요일 데이터 없음',
          serverReport.mostActiveHourBucket ? `가장 활발한 시간대: **${serverReport.mostActiveHourBucket[0]}**` : '시간대 데이터 없음',
        ].join('\n'),
        inline: false,
      },
      {
        name: '📍 채널 순위',
        value: serverReport.topChannels.length
          ? serverReport.topChannels.map(([id, c], i) => `${i + 1}. #${channelName(id)} — ${fmt(c)}회`).join('\n')
          : '메시지 채널 데이터 없음',
        inline: true,
      },
      {
        name: '🎙️ 음성채팅',
        value: serverReport.totalVoiceMinutes
          ? [
            `총 **${fmt(serverReport.totalVoiceMinutes)}분**`,
            serverReport.topVoiceChannel ? `최다 접속: #${channelName(serverReport.topVoiceChannel[0])}` : null,
          ].filter(Boolean).join('\n')
          : '음성채팅 기록 없음',
        inline: true,
      },
      {
        name: '😀 서버 최애 이모지',
        value: serverReport.topEmojis.length
          ? serverReport.topEmojis.map(([emoji, c], i) => `${i + 1}. ${emoji} — ${fmt(c)}회`).join('\n')
          : '이모지 사용 기록 없음',
        inline: true,
      },
      {
        name: '👑 메시지 랭킹 TOP 5',
        value: serverReport.topUsers.length
          ? serverReport.topUsers.slice(0, 5).map((u, i) => `${i + 1}. ${userName(u.userId)} — ${fmt(u.messageCount)}개`).join('\n')
          : '랭킹 데이터 없음',
        inline: false,
      },
      {
        name: '🎖️ 수상자',
        value: [
          serverReport.nightOwlAward ? `🦉 올빼미상: **${userName(serverReport.nightOwlAward.userId)}**` : null,
          serverReport.reactionKingAward ? `💛 반응왕: **${userName(serverReport.reactionKingAward.userId)}** (${fmt(serverReport.reactionKingAward.count)}회)` : null,
          serverReport.topReactedMessageOverall
            ? `🌟 인기글: **${userName(serverReport.topReactedMessageOverall.userId)}**의 "${truncate(serverReport.topReactedMessageOverall.message.content, 60)}" (리액션 ${fmt(serverReport.topReactedMessageOverall.message.reactionCount)}개)`
            : null,
        ].filter(Boolean).join('\n') || '수상자를 가릴 만큼 데이터가 쌓이지 않았어요',
        inline: false,
      },
    )
    .setFooter({ text: '올빼미상/반응왕은 메시지 10개 이상 보낸 멤버 중에서만 선정됩니다.' })
    .setTimestamp();

  return embed;
}

module.exports = { buildReportEmbed, buildServerReportEmbed };
