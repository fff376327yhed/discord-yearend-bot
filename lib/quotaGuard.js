const { FIRESTORE_DAILY_SAFETY_LIMITS } = require('../config');

/**
 * Firestore 읽기/쓰기/삭제 횟수를 하루 단위로 세는 아주 가벼운 인메모리 카운터.
 * db/firebaseAdapter.js 의 각 메서드가 호출될 때마다 record() 로 누적시키고,
 * lib/aggregator.js(야간 cron), lib/historyBackfill.js(백필) 가 무거운 작업을 시작하기 전에
 * isNearLimit() 으로 "오늘 더 써도 안전한지"를 확인함.
 *
 * 한계: 프로세스 메모리에만 있어서 재시작하면 카운트가 0으로 리셋됨. 완벽한 할당량 보장이
 * 아니라 "한 프로세스가 짧은 시간에 몰아서 쓰는 것"을 막기 위한 용도임 — DB_PROVIDER=memory
 * 일 땐 애초에 이 모듈이 호출되지 않아서 항상 안전(= 항상 false)하게 동작함.
 */

let currentDateStr = null;
let counts = { reads: 0, writes: 0, deletes: 0 };

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function resetIfNewDay() {
  const t = todayStr();
  if (t !== currentDateStr) {
    currentDateStr = t;
    counts = { reads: 0, writes: 0, deletes: 0 };
  }
}

/** @param {'reads'|'writes'|'deletes'} type */
function record(type, n = 1) {
  if (!n || n <= 0) return;
  resetIfNewDay();
  counts[type] += n;
}

/** @param {'reads'|'writes'|'deletes'} type */
function isNearLimit(type) {
  resetIfNewDay();
  return counts[type] >= FIRESTORE_DAILY_SAFETY_LIMITS[type];
}

function getUsage() {
  resetIfNewDay();
  return { dateStr: currentDateStr, counts: { ...counts }, limits: FIRESTORE_DAILY_SAFETY_LIMITS };
}

module.exports = { record, isNearLimit, getUsage };
