const dayjs = require('dayjs');

/**
 * dailyAggregate 배열(여러 유저, 여러 날짜 섞여있음)을 날짜별로 합산하고,
 * startDateStr ~ endDateStr 사이 모든 날짜(메시지가 0개인 날도 포함)를 채워서 CSV 문자열로 반환.
 */
function buildDailyMessageCsv(guildAggregates, startDateStr, endDateStr) {
  const byDate = {};
  for (const a of guildAggregates) {
    byDate[a.dateStr] = (byDate[a.dateStr] || 0) + (a.messageCount || 0);
  }

  const lines = ['날짜,메시지수'];
  let cursor = dayjs(startDateStr);
  const end = dayjs(endDateStr);
  while (!cursor.isAfter(end)) {
    const d = cursor.format('YYYY-MM-DD');
    lines.push(`${d},${byDate[d] || 0}`);
    cursor = cursor.add(1, 'day');
  }
  return lines.join('\n');
}

module.exports = { buildDailyMessageCsv };
