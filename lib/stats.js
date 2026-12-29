const dayjs = require('dayjs');
const { TOP_N, HOUR_BUCKET_SIZE, NIGHT_HOURS, TITLE_THRESHOLDS } = require('../config');
const { mergeWordFreq, topN } = require('./wordFreq');

function sumBy(aggregates, key) {
  return aggregates.reduce((acc, a) => acc + (a[key] || 0), 0);
}

function mergeCountMaps(aggregates, key) {
  const merged = {};
  for (const a of aggregates) {
    for (const [k, v] of Object.entries(a[key] || {})) {
      merged[k] = (merged[k] || 0) + v;
    }
  }
  return merged;
}

function topEntries(map, n) {
  return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** 요일별 메시지 수 집계 (dateStr 기준 요일 계산) */
function dayOfWeekCounts(aggregates) {
  const counts = [0, 0, 0, 0, 0, 0, 0]; // 일~토
  for (const a of aggregates) {
    const dow = dayjs(a.dateStr).day();
    counts[dow] += a.messageCount || 0;
  }
  return counts;
}

/** hourCounts(0~23) 를 HOUR_BUCKET_SIZE 시간 단위 구간으로 묶음 */
function hourBuckets(mergedHourCounts) {
  const buckets = {};
  for (const [hourStr, count] of Object.entries(mergedHourCounts)) {
    const hour = Number(hourStr);
    const bucketStart = Math.floor(hour / HOUR_BUCKET_SIZE) * HOUR_BUCKET_SIZE;
    const label = `${String(bucketStart).padStart(2, '0')}~${String(bucketStart + HOUR_BUCKET_SIZE).padStart(2, '0')}시`;
    buckets[label] = (buckets[label] || 0) + count;
  }
  return topEntries(buckets, 1)[0] || null; // 가장 활발한 구간 하나
}

/** dateStr 오름차순 정렬된 집계에서 "활동이 있었던 날" 기준 최장 연속 출석일 계산 */
function longestStreak(aggregates) {
  const dates = [...new Set(aggregates.filter((a) => (a.messageCount || 0) > 0).map((a) => a.dateStr))].sort();
  if (dates.length === 0) return 0;

  let longest = 1;
  let current = 1;
  for (let i = 1; i < dates.length; i++) {
    const prev = dayjs(dates[i - 1]);
    const curr = dayjs(dates[i]);
    if (curr.diff(prev, 'day') === 1) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 1;
    }
  }
  return longest;
}

const DOW_LABEL = ['일', '월', '화', '수', '목', '금', '토'];

/** 기간 내 메시지가 있었던 날짜 중 가장 빠른/늦은 날짜 */
function firstLastActiveDate(aggregates) {
  const dates = aggregates.filter((a) => (a.messageCount || 0) > 0).map((a) => a.dateStr).sort();
  if (dates.length === 0) return { firstActiveDate: null, lastActiveDate: null };
  return { firstActiveDate: dates[0], lastActiveDate: dates[dates.length - 1] };
}

/** 여러 날짜의 topReactedMessage 중 reactionCount 가 가장 높은 하나를 고름 */
function bestTopReactedMessage(aggregates) {
  let best = null;
  for (const a of aggregates) {
    const m = a.topReactedMessage;
    if (m && (!best || m.reactionCount > best.reactionCount)) best = m;
  }
  return best;
}

/**
 * 다른 연말정산/wrapped류 봇들의 "award"(올빼미, 반응왕 등) 기능을 참고해서 추가한
 * 간단한 규칙 기반 칭호 — AI 판단이 아니라 숫자 기준(config.js TITLE_THRESHOLDS)으로만 결정됨.
 * 여러 조건을 동시에 만족해도 하나만 고르며, 더 특이한(드문) 조건을 우선함.
 */
function pickTitle({ totalMessages, longestStreakDays, nightMessageRatio, mediaRatio, reactionGivenRatio, topReactedMessage }) {
  if (totalMessages === 0) return null;
  const t = TITLE_THRESHOLDS;
  if (longestStreakDays >= t.streakDays) return { label: '출석왕', emoji: '👑' };
  if (topReactedMessage && topReactedMessage.reactionCount >= t.popularMessageReactions) return { label: '인기 스타', emoji: '🌟' };
  if (nightMessageRatio >= t.nightOwlRatio) return { label: '올빼미', emoji: '🦉' };
  if (mediaRatio >= t.mediaRatio) return { label: '짤방 장인', emoji: '🖼️' };
  if (reactionGivenRatio >= t.reactionGivenRatio) return { label: '분위기 메이커', emoji: '💛' };
  return { label: '성실한 멤버', emoji: '🙂' };
}

/**
 * @param {object[]} userAggregates  해당 유저의 기간 내 dailyAggregate 배열
 * @param {object[]} guildAggregates 같은 기간 길드 전체(모든 유저) dailyAggregate 배열 — 서버 비교용
 * @param {string} userId
 */
function buildReport(userAggregates, guildAggregates, userId) {
  const totalMessages = sumBy(userAggregates, 'messageCount');
  const totalChars = sumBy(userAggregates, 'charCount');
  const totalWords = sumBy(userAggregates, 'wordCount');
  const totalVoiceMinutes = sumBy(userAggregates, 'voiceMinutes');
  const totalImages = sumBy(userAggregates, 'imageCount');
  const totalGifs = sumBy(userAggregates, 'gifCount');
  const totalVideos = sumBy(userAggregates, 'videoCount');
  const totalReactionsGiven = sumBy(userAggregates, 'reactionsGivenCount');

  const activeDays = userAggregates.filter((a) => (a.messageCount || 0) > 0).length;
  const avgPerActiveDay = activeDays > 0 ? Math.round(totalMessages / activeDays) : 0;

  const dowCounts = dayOfWeekCounts(userAggregates);
  const mostActiveDowIdx = dowCounts.indexOf(Math.max(...dowCounts));

  const mergedHourCounts = mergeCountMaps(userAggregates, 'hourCounts');
  const mostActiveHourBucket = hourBuckets(mergedHourCounts);

  const mergedChannelCounts = mergeCountMaps(userAggregates, 'channelCounts');
  const topChannels = topEntries(mergedChannelCounts, TOP_N);

  const mergedVoiceChannelMinutes = mergeCountMaps(userAggregates, 'voiceChannelMinutes');
  const topVoiceChannel = topEntries(mergedVoiceChannelMinutes, 1)[0] || null;

  const mergedEmoji = mergeCountMaps(userAggregates, 'emojiCounts');
  const topEmojis = topEntries(mergedEmoji, TOP_N);

  const mergedMentions = mergeCountMaps(userAggregates, 'mentionCounts');
  const mergedReplies = mergeCountMaps(userAggregates, 'replyCounts');
  // "대화 상대" = 멘션 + 답장 합산 상위
  const buddyScore = {};
  for (const [k, v] of Object.entries(mergedMentions)) buddyScore[k] = (buddyScore[k] || 0) + v;
  for (const [k, v] of Object.entries(mergedReplies)) buddyScore[k] = (buddyScore[k] || 0) + v;
  const topBuddies = topEntries(buddyScore, TOP_N);

  const wordFreqList = userAggregates.map((a) => a.wordFreq || {});
  const mergedWordFreq = mergeWordFreq(wordFreqList);
  const topWords = topN(mergedWordFreq, TOP_N);

  const streak = longestStreak(userAggregates);
  const { firstActiveDate, lastActiveDate } = firstLastActiveDate(userAggregates);
  const topReactedMessage = bestTopReactedMessage(userAggregates);

  const nightMessages = NIGHT_HOURS.reduce((acc, h) => acc + (mergedHourCounts[String(h)] || 0), 0);
  const nightMessageRatio = totalMessages > 0 ? nightMessages / totalMessages : 0;
  const mediaRatio = totalMessages > 0 ? (totalImages + totalGifs + totalVideos) / totalMessages : 0;
  const reactionGivenRatio = totalMessages > 0 ? totalReactionsGiven / totalMessages : 0;
  const title = pickTitle({ totalMessages, longestStreakDays: streak, nightMessageRatio, mediaRatio, reactionGivenRatio, topReactedMessage });

  // ---- 서버 전체 대비 비교 ----
  const guildTotalMessages = sumBy(guildAggregates, 'messageCount');
  const sharePercent = guildTotalMessages > 0
    ? Number(((totalMessages / guildTotalMessages) * 100).toFixed(1))
    : 0;

  // 유저별 합산 메시지수로 순위 계산
  const perUserTotals = {};
  for (const a of guildAggregates) {
    perUserTotals[a.userId] = (perUserTotals[a.userId] || 0) + (a.messageCount || 0);
  }
  const ranked = Object.entries(perUserTotals).sort((a, b) => b[1] - a[1]);
  const rank = ranked.findIndex(([uid]) => uid === userId) + 1; // 1-based, 0이면 못 찾음
  const totalRankedUsers = ranked.length;

  return {
    totalMessages,
    totalChars,
    totalWords,
    totalVoiceMinutes,
    totalImages,
    totalGifs,
    totalVideos,
    totalReactionsGiven,
    activeDays,
    avgPerActiveDay,
    firstActiveDate,
    lastActiveDate,
    topReactedMessage, // { messageId, channelId, content, reactionCount } | null
    title,              // { label, emoji } | null
    mostActiveDow: dowCounts.some((c) => c > 0) ? DOW_LABEL[mostActiveDowIdx] : null,
    mostActiveHourBucket, // [label, count] | null
    topChannels,          // [[channelId, count], ...]
    topVoiceChannel,      // [channelId, minutes] | null
    topEmojis,            // [[emoji, count], ...]
    topBuddies,           // [[userId, score], ...]
    topWords,              // [[word, count], ...]
    longestStreakDays: streak,
    guildSharePercent: sharePercent,
    rank: rank || null,
    totalRankedUsers,
  };
}

function groupByUser(aggregates) {
  const map = {};
  for (const a of aggregates) {
    if (!map[a.userId]) map[a.userId] = [];
    map[a.userId].push(a);
  }
  return map;
}

/**
 * "개인"이 아니라 길드(서버) 전체를 하나의 단위로 본 통계.
 * @param {object[]} guildAggregates 기간 내 길드 전체(모든 유저) dailyAggregate 배열
 */
function buildServerReport(guildAggregates) {
  const totalMessages = sumBy(guildAggregates, 'messageCount');
  const totalChars = sumBy(guildAggregates, 'charCount');
  const totalVoiceMinutes = sumBy(guildAggregates, 'voiceMinutes');
  const totalImages = sumBy(guildAggregates, 'imageCount');
  const totalGifs = sumBy(guildAggregates, 'gifCount');
  const totalVideos = sumBy(guildAggregates, 'videoCount');

  const byUser = groupByUser(guildAggregates);
  const userIds = Object.keys(byUser);

  const topUsers = userIds
    .map((uid) => ({ userId: uid, messageCount: sumBy(byUser[uid], 'messageCount') }))
    .filter((u) => u.messageCount > 0)
    .sort((a, b) => b.messageCount - a.messageCount);
  const totalActiveUsers = topUsers.length;

  const dowCounts = dayOfWeekCounts(guildAggregates);
  const mostActiveDowIdx = dowCounts.indexOf(Math.max(...dowCounts));
  const mergedHourCounts = mergeCountMaps(guildAggregates, 'hourCounts');
  const mostActiveHourBucket = hourBuckets(mergedHourCounts);

  const mergedChannelCounts = mergeCountMaps(guildAggregates, 'channelCounts');
  const topChannels = topEntries(mergedChannelCounts, TOP_N);

  const mergedVoiceChannelMinutes = mergeCountMaps(guildAggregates, 'voiceChannelMinutes');
  const topVoiceChannel = topEntries(mergedVoiceChannelMinutes, 1)[0] || null;

  const mergedEmoji = mergeCountMaps(guildAggregates, 'emojiCounts');
  const topEmojis = topEntries(mergedEmoji, TOP_N);

  // ---- 수상자(award) — 다른 wrapped류 봇들의 "올빼미상/반응왕" 같은 기능 참고 ----
  const MIN_MESSAGES_FOR_AWARD = 10; // 메시지가 너무 적으면 비율 지표가 왜곡돼서 최소 기준을 둠
  let nightOwlAward = null;
  let reactionKingAward = null;

  for (const uid of userIds) {
    const rows = byUser[uid];
    const userMessages = sumBy(rows, 'messageCount');
    if (userMessages < MIN_MESSAGES_FOR_AWARD) continue;

    const hourCounts = mergeCountMaps(rows, 'hourCounts');
    const nightMessages = NIGHT_HOURS.reduce((acc, h) => acc + (hourCounts[String(h)] || 0), 0);
    const nightRatio = nightMessages / userMessages;
    if (!nightOwlAward || nightRatio > nightOwlAward.ratio) nightOwlAward = { userId: uid, ratio: nightRatio };

    const reactionsGiven = sumBy(rows, 'reactionsGivenCount');
    if (!reactionKingAward || reactionsGiven > reactionKingAward.count) reactionKingAward = { userId: uid, count: reactionsGiven };
  }

  // 전체 통틀어 가장 반응 많이 받은 메시지 (+ 작성자)
  let topReactedMessageOverall = null;
  for (const a of guildAggregates) {
    if (a.topReactedMessage && (!topReactedMessageOverall || a.topReactedMessage.reactionCount > topReactedMessageOverall.message.reactionCount)) {
      topReactedMessageOverall = { userId: a.userId, message: a.topReactedMessage };
    }
  }

  return {
    totalMessages,
    totalChars,
    totalVoiceMinutes,
    totalImages,
    totalGifs,
    totalVideos,
    totalActiveUsers,
    topUsers,                  // [{ userId, messageCount }, ...] (정렬됨, 전체)
    mostActiveDow: dowCounts.some((c) => c > 0) ? DOW_LABEL[mostActiveDowIdx] : null,
    mostActiveHourBucket,
    topChannels,
    topVoiceChannel,
    topEmojis,
    nightOwlAward,              // { userId, ratio } | null
    reactionKingAward,          // { userId, count } | null
    topReactedMessageOverall,    // { userId, message: { messageId, channelId, content, reactionCount } } | null
  };
}

/** 서버 리포트 임베드를 그리기 전에 닉네임 해석이 필요한 유저 ID 목록 (member fetch용) */
function collectServerReportUserIds(serverReport, limit = 5) {
  const ids = new Set();
  for (const u of serverReport.topUsers.slice(0, limit)) ids.add(u.userId);
  if (serverReport.nightOwlAward) ids.add(serverReport.nightOwlAward.userId);
  if (serverReport.reactionKingAward) ids.add(serverReport.reactionKingAward.userId);
  if (serverReport.topReactedMessageOverall) ids.add(serverReport.topReactedMessageOverall.userId);
  return [...ids];
}

module.exports = { buildReport, buildServerReport, collectServerReportUserIds };
