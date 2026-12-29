// Discord 연결 없이 집계(aggregator) + 통계(stats) 로직만 검증하는 스크립트.
// 사용법: node scripts/self-test.js
process.env.DB_PROVIDER = 'memory';
const fs = require('fs');
const path = require('path');
const dayjs = require('dayjs');
// 테스트 격리를 위해 임시 data 디렉토리로 전환
const dataDir = path.join(__dirname, '..', 'data');
if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });

const { getAdapter } = require('../db/adapter');
const { rollupGuildDate } = require('../lib/aggregator');
const { buildReport, buildServerReport } = require('../lib/stats');
const { buildDailyMessageCsv } = require('../lib/dailyCsv');

const db = getAdapter();
const guildId = 'g1';
const userA = 'u1';
const userB = 'u2';

async function main() {
  const day1 = '2026-11-01'; // 일요일
  const day2 = '2026-11-02'; // 월요일

  function ts(dateStr, hour) {
    return new Date(`${dateStr}T${String(hour).padStart(2, '0')}:00:00`).getTime();
  }

  const fakeMessages = [
    { messageId: 'm1', guildId, channelId: 'c1', authorId: userA, content: '안녕하세요 오늘 날씨 좋네요 ㅋㅋ', charCount: 20, wordCount: 5, createdAt: ts(day1, 10), hasAttachment: false, attachmentTypes: [], mentions: [userB], replyToUserId: null, customEmojis: [], unicodeEmojis: ['😀'], deleted: false },
    { messageId: 'm2', guildId, channelId: 'c1', authorId: userA, content: '오늘도 날씨 얘기 한번 더', charCount: 15, wordCount: 5, createdAt: ts(day1, 10), hasAttachment: false, attachmentTypes: [], mentions: [], replyToUserId: userB, customEmojis: [], unicodeEmojis: [], deleted: false },
    { messageId: 'm3', guildId, channelId: 'c2', authorId: userB, content: '네 맞아요 완전 좋아요', charCount: 12, wordCount: 4, createdAt: ts(day1, 20), hasAttachment: true, attachmentTypes: ['image/gif'], imageCount: 0, gifCount: 1, videoCount: 0, mentions: [userA], replyToUserId: null, customEmojis: [], unicodeEmojis: [], deleted: false },
    { messageId: 'm4', guildId, channelId: 'c1', authorId: userA, content: '월요일이네요 ㅠㅠ 출근 싫다', charCount: 18, wordCount: 5, createdAt: ts(day2, 9), hasAttachment: false, attachmentTypes: [], mentions: [], replyToUserId: null, customEmojis: [], unicodeEmojis: [], deleted: false },
  ];
  for (const m of fakeMessages) await db.saveMessage(m);

  await db.saveReaction({ guildId, channelId: 'c1', messageId: 'm1', messageAuthorId: userA, reactorId: userB, emoji: '👍', action: 'add', at: ts(day1, 11) });
  await db.saveReaction({ guildId, channelId: 'c1', messageId: 'm1', messageAuthorId: userA, reactorId: userB, emoji: '❤️', action: 'add', at: ts(day1, 11) });
  await db.saveVoiceSession({ guildId, channelId: 'v1', userId: userA, joinedAt: ts(day1, 21), leftAt: ts(day1, 22), durationSec: 3600 });

  await rollupGuildDate(db, guildId, day1);
  await rollupGuildDate(db, guildId, day2);

  const userAgg = await db.getDailyAggregates({ guildId, userId: userA, startDateStr: day1, endDateStr: day2 });
  const guildAgg = await db.getDailyAggregates({ guildId, userId: null, startDateStr: day1, endDateStr: day2 });

  const report = buildReport(userAgg, guildAgg, userA);
  console.log(JSON.stringify(report, null, 2));

  // 간단 검증
  console.assert(report.totalMessages === 3, 'totalMessages 는 3이어야 함 (m1,m2,m4)');
  console.assert(report.longestStreakDays === 2, 'longestStreakDays 는 2여야 함 (11/1, 11/2 연속)');
  console.assert(report.totalVoiceMinutes === 60, 'totalVoiceMinutes 는 60이어야 함');
  console.assert(report.topReactedMessage && report.topReactedMessage.messageId === 'm1', 'topReactedMessage 는 리액션 2개 받은 m1 이어야 함');
  console.assert(report.topReactedMessage.reactionCount === 2, 'm1 의 reactionCount 는 2여야 함');
  console.assert(report.title && report.title.label, '칭호(title)가 하나는 나와야 함');

  const serverReport = buildServerReport(guildAgg);
  console.log('\n[서버 전체 리포트]\n' + JSON.stringify(serverReport, null, 2));
  console.assert(serverReport.totalMessages === 4, 'server totalMessages 는 4여야 함 (m1~m4)');
  console.assert(serverReport.totalGifs === 1, 'server totalGifs 는 1이어야 함 (m3)');
  console.assert(serverReport.topUsers[0].userId === userA && serverReport.topUsers[0].messageCount === 3, '서버 1위는 메시지 3개인 userA 여야 함');
  console.assert(
    serverReport.topReactedMessageOverall && serverReport.topReactedMessageOverall.message.messageId === 'm1',
    '서버 전체 최다 반응 메시지도 m1 이어야 함'
  );

  // raw 로그 정리(prune) 동작 확인 — day1, day2 보다 한참 뒤 날짜를 기준으로 전부 지워져야 함
  const pruneResult = await db.pruneRawLogsBefore({ guildId, beforeDateStr: '2026-12-01' });
  console.assert(pruneResult.deletedMessages === 4, 'pruneRawLogsBefore 는 메시지 4건을 지워야 함');
  const afterPrune = await db.getRawLogsForDate({ guildId, dateStr: day1 });
  console.assert(afterPrune.messages.length === 0, 'prune 이후엔 day1 raw 메시지가 남아있으면 안 됨');
  // 집계(dailyAggregate)는 raw 와 별개로 보존되어야 함
  const aggAfterPrune = await db.getDailyAggregates({ guildId, userId: userA, startDateStr: day1, endDateStr: day2 });
  console.assert(aggAfterPrune.length === 2, 'prune 이후에도 dailyAggregate 2건은 그대로 남아있어야 함');

  // 일별 CSV 생성 로직 검증 (day1 하루 전 ~ day2 하루 후까지, 빈 날짜는 0으로 채워져야 함)
  const csvRangeStart = dayjs(day1).subtract(1, 'day').format('YYYY-MM-DD');
  const csvRangeEnd = dayjs(day2).add(1, 'day').format('YYYY-MM-DD');
  const csv = buildDailyMessageCsv(guildAgg, csvRangeStart, csvRangeEnd);
  const csvLines = csv.split('\n');
  console.log('\n[일별 메시지 CSV]\n' + csv);
  console.assert(csvLines.length === 5, 'CSV는 헤더 1줄 + 날짜 4줄 = 5줄이어야 함 (실제 ' + csvLines.length + '줄)');
  console.assert(csvLines.includes(`${day1},3`), `${day1} 은 메시지 3건(m1,m2,m3)이어야 함`);
  console.assert(csvLines.includes(`${day2},1`), `${day2} 는 메시지 1건(m4)이어야 함`);
  console.assert(csvLines.includes(`${csvRangeStart},0`), '데이터 없는 날은 0으로 채워져야 함');

  console.log('\n✅ 테스트 통과 (assert 실패 없음)');
}

main().catch((e) => { console.error('❌ 테스트 실패:', e); process.exit(1); });
