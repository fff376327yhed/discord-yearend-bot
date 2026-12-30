const cron = require('node-cron');
const dayjs = require('dayjs');
const { DAILY_ROLLUP_CRON, RAW_LOG_RETENTION_DAYS } = require('../config');
const { buildWordFreq } = require('./wordFreq');
const quotaGuard = require('./quotaGuard');

/**
 * 특정 길드의 특정 날짜(dateStr, YYYY-MM-DD) raw 로그를 유저별로 묶어서
 * dailyAggregate 레코드 배열로 변환.
 * raw 로그 자체는 그대로 두고(필요하면 나중에 원문 재조회용), 집계 결과만 별도 저장.
 */
async function rollupGuildDate(db, guildId, dateStr) {
  const { messages, reactions, voiceSessions } = await db.getRawLogsForDate({ guildId, dateStr });

  /** @type {Record<string, any>} userId -> 누적 중인 집계 객체 */
  const byUser = {};

  function ensureUser(userId) {
    if (!byUser[userId]) {
      byUser[userId] = {
        guildId,
        userId,
        dateStr,
        messageCount: 0,
        charCount: 0,
        wordCount: 0,
        voiceMinutes: 0,
        voiceChannelMinutes: {},
        channelCounts: {},
        emojiCounts: {},
        mentionCounts: {},
        replyCounts: {},
        hourCounts: {}, // '0'~'23' -> 횟수
        imageCount: 0,
        gifCount: 0,
        videoCount: 0,
        topReactedMessage: null, // { messageId, channelId, content, reactionCount } | null
        reactionsGivenCount: 0, // 남한테 리액션을 눌러준 횟수 (emojiCounts는 메시지+리액션이 섞여있어서 따로 뺌)
        _contentsForWordFreq: [], // 집계 끝나면 wordFreq 로 변환 후 제거
      };
    }
    return byUser[userId];
  }

  for (const m of messages) {
    if (m.deleted) continue; // 삭제된 메시지는 통계에서 제외 (정책: 필요시 변경 가능)
    const u = ensureUser(m.authorId);
    u.messageCount += 1;
    u.charCount += m.charCount || 0;
    u.wordCount += m.wordCount || 0;
    u.channelCounts[m.channelId] = (u.channelCounts[m.channelId] || 0) + 1;
    u._contentsForWordFreq.push(m.content || '');

    const hour = String(new Date(m.createdAt).getHours());
    u.hourCounts[hour] = (u.hourCounts[hour] || 0) + 1;

    for (const emoji of [...(m.customEmojis || []), ...(m.unicodeEmojis || [])]) {
      u.emojiCounts[emoji] = (u.emojiCounts[emoji] || 0) + 1;
    }
    for (const targetId of m.mentions || []) {
      u.mentionCounts[targetId] = (u.mentionCounts[targetId] || 0) + 1;
    }
    if (m.replyToUserId) {
      u.replyCounts[m.replyToUserId] = (u.replyCounts[m.replyToUserId] || 0) + 1;
    }

    u.imageCount += m.imageCount || 0;
    u.gifCount += m.gifCount || 0;
    u.videoCount += m.videoCount || 0;
  }

  // 메시지별 "받은 리액션 수" 집계 (작성자별로 그날의 최고 득표 메시지를 뽑기 위함)
  const reactionCountByMessageId = {};
  for (const r of reactions) {
    if (r.action !== 'add') continue; // remove 는 카운트에서 제외
    reactionCountByMessageId[r.messageId] = (reactionCountByMessageId[r.messageId] || 0) + 1;

    const u = ensureUser(r.reactorId);
    u.emojiCounts[r.emoji] = (u.emojiCounts[r.emoji] || 0) + 1;
    u.reactionsGivenCount += 1;
  }

  for (const m of messages) {
    if (m.deleted) continue;
    const reactionCount = reactionCountByMessageId[m.messageId] || 0;
    if (reactionCount === 0) continue;
    const u = ensureUser(m.authorId);
    if (!u.topReactedMessage || reactionCount > u.topReactedMessage.reactionCount) {
      u.topReactedMessage = { messageId: m.messageId, channelId: m.channelId, content: m.content || '', reactionCount };
    }
  }

  for (const v of voiceSessions) {
    const u = ensureUser(v.userId);
    const minutes = Math.round((v.durationSec || 0) / 60);
    u.voiceMinutes += minutes;
    u.voiceChannelMinutes[v.channelId] = (u.voiceChannelMinutes[v.channelId] || 0) + minutes;
  }

  const aggregates = Object.values(byUser).map((u) => {
    const wordFreq = buildWordFreq(u._contentsForWordFreq);
    delete u._contentsForWordFreq;
    return { ...u, wordFreq };
  });

  for (const agg of aggregates) {
    await db.saveDailyAggregate(agg);
  }

  return aggregates;
}

/**
 * 여러 길드에 대해 "어제" 날짜를 집계. index.js 에서 봇이 참여 중인 길드 ID 목록을 넘겨줌.
 */
async function rollupYesterdayForGuilds(db, guildIds) {
  const dateStr = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
  for (const guildId of guildIds) {
    if (quotaGuard.isNearLimit('writes') || quotaGuard.isNearLimit('reads')) {
      console.warn(`[aggregator] 오늘 Firestore 사용량이 안전 한도에 가까워져서 나머지 집계는 내일로 미룹니다. (${JSON.stringify(quotaGuard.getUsage().counts)})`);
      break;
    }
    const already = await db.hasAggregateForDate({ guildId, dateStr });
    if (already) continue; // 중복 집계 방지
    try {
      const result = await rollupGuildDate(db, guildId, dateStr);
      console.log(`[aggregator] ${guildId} / ${dateStr} 집계 완료 (${result.length}명)`);
    } catch (e) {
      console.error(`[aggregator] ${guildId} / ${dateStr} 집계 실패:`, e);
    }
  }
}

/**
 * RAW_LOG_RETENTION_DAYS 보다 오래된 raw 로그(이미 dailyAggregate 로 집계 완료된 것들)를 정리.
 * 채팅이 많은 서버일수록 raw 로그가 빠르게 쌓이므로, 집계 후에는 오래 들고 있을 이유가 없음.
 */
async function pruneOldRawLogsForGuilds(db, guildIds) {
  const cutoffDateStr = dayjs().subtract(RAW_LOG_RETENTION_DAYS, 'day').format('YYYY-MM-DD');
  for (const guildId of guildIds) {
    if (quotaGuard.isNearLimit('reads') || quotaGuard.isNearLimit('deletes')) {
      console.warn(`[aggregator] 오늘 Firestore 사용량이 안전 한도에 가까워져서 나머지 raw 로그 정리는 내일로 미룹니다. (${JSON.stringify(quotaGuard.getUsage().counts)})`);
      break;
    }
    try {
      const result = await db.pruneRawLogsBefore({ guildId, beforeDateStr: cutoffDateStr });
      const total = result.deletedMessages + result.deletedReactions + result.deletedVoiceSessions;
      if (total > 0) console.log(`[aggregator] ${guildId} / ${cutoffDateStr} 이전 raw 로그 ${total}건 정리`);
    } catch (e) {
      console.error(`[aggregator] ${guildId} raw 로그 정리 실패:`, e);
    }
  }
}

/** index.js 에서 호출: cron 등록만 하고 바로 리턴 */
function scheduleDailyRollup(client, db) {
  cron.schedule(DAILY_ROLLUP_CRON, async () => {
    const guildIds = [...client.guilds.cache.keys()];
    await rollupYesterdayForGuilds(db, guildIds);
    await pruneOldRawLogsForGuilds(db, guildIds);
  });
  console.log(`[aggregator] 일일 집계 cron 등록됨: ${DAILY_ROLLUP_CRON} (raw 로그는 ${RAW_LOG_RETENTION_DAYS}일 보관 후 자동 삭제)`);
}

module.exports = { rollupGuildDate, rollupYesterdayForGuilds, pruneOldRawLogsForGuilds, scheduleDailyRollup };
