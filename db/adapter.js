/**
 * DB 어댑터 "계약(interface)" 정의 파일.
 *
 * 이 봇의 다른 모든 코드(events/*, commands/*, lib/*)는 이 파일이 export 하는
 * 메서드 "이름과 입출력 형태"만 알고 동작합니다. 즉, 아래 메서드들을 실제로
 * Firebase/Redis/그 무엇이든 원하는 DB로 구현해서 바꿔 끼우기만 하면
 * 나머지 코드는 한 줄도 건드릴 필요가 없습니다.
 *
 * 연결 순서 제안:
 *   1) db/firebaseAdapter.js (또는 원하는 이름) 파일을 새로 만들고
 *      아래 class 의 각 메서드를 Firestore 호출로 구현
 *   2) 맨 아래 getAdapter() 의 분기에 'firebase' 케이스 추가
 *   3) .env 의 DB_PROVIDER=firebase 로 전환
 *
 * 지금은 DB_PROVIDER=memory (기본값) 상태로, db/memoryStore.js 가
 * 이 계약을 그대로 구현한 "휘발성 임시 구현체"라서 DB 없이도 바로 실행/테스트가 됩니다.
 */

class DBAdapter {
  // ---------- raw 로그 저장 (실시간 이벤트 발생 시 1건씩 호출됨) ----------

  /**
   * @param {{
   *   messageId: string, guildId: string, channelId: string, authorId: string,
   *   content: string, charCount: number, wordCount: number, createdAt: number,
   *   hasAttachment: boolean, attachmentTypes: string[],
   *   imageCount: number, gifCount: number, videoCount: number,
   *   mentions: string[], replyToUserId: string|null,
   *   customEmojis: string[], unicodeEmojis: string[],
   * }} message
   */
  async saveMessage(message) { throw new Error('not implemented'); }

  /** @param {{ messageId: string, guildId: string }} info */
  async markMessageDeleted(info) { throw new Error('not implemented'); }

  /** @param {{ messageId: string, guildId: string, newContent: string, editedAt: number }} info */
  async markMessageEdited(info) { throw new Error('not implemented'); }

  /**
   * @param {{
   *   guildId: string, channelId: string, messageId: string, messageAuthorId: string,
   *   reactorId: string, emoji: string, action: 'add'|'remove', at: number,
   * }} reaction
   */
  async saveReaction(reaction) { throw new Error('not implemented'); }

  /**
   * @param {{
   *   guildId: string, channelId: string, userId: string,
   *   joinedAt: number, leftAt: number, durationSec: number,
   * }} session
   */
  async saveVoiceSession(session) { throw new Error('not implemented'); }

  // ---------- 일일 집계 (cron 이 매일 raw 로그를 말아서 씀) ----------

  /**
   * 특정 날짜(YYYY-MM-DD, 서버 로컬 기준)의 raw 메시지/리액션/보이스 로그를 모두 가져옴.
   * cron 이 이 데이터를 바탕으로 dailyAggregate 를 계산해서 saveDailyAggregate 로 저장함.
   * @param {{ guildId: string, dateStr: string }} params
   * @returns {Promise<{ messages: object[], reactions: object[], voiceSessions: object[] }>}
   */
  async getRawLogsForDate(params) { throw new Error('not implemented'); }

  /**
   * @param {{
   *   guildId: string, userId: string, dateStr: string,
   *   messageCount: number, charCount: number, wordCount: number,
   *   voiceMinutes: number, voiceChannelMinutes: Record<string, number>, channelCounts: Record<string, number>,
   *   emojiCounts: Record<string, number>, mentionCounts: Record<string, number>,
   *   replyCounts: Record<string, number>, hourCounts: Record<string, number>,
   *   wordFreq: Record<string, number>,
   *   imageCount: number, gifCount: number, videoCount: number, reactionsGivenCount: number,
   *   topReactedMessage: { messageId: string, channelId: string, content: string, reactionCount: number }|null,
   * }} aggregate
   */
  async saveDailyAggregate(aggregate) { throw new Error('not implemented'); }

  /**
   * 기간(startDateStr ~ endDateStr, inclusive) 동안의 dailyAggregate 를 전부 가져옴.
   * 연말정산 리포트(lib/stats.js)가 이 결과만 가지고 모든 통계를 계산함.
   * @param {{ guildId: string, userId: string|null, startDateStr: string, endDateStr: string }} params
   *   userId 가 null 이면 해당 길드 전체 유저의 집계를 반환 (서버 비교용)
   * @returns {Promise<object[]>} dailyAggregate 레코드 배열
   */
  async getDailyAggregates(params) { throw new Error('not implemented'); }

  /** 집계가 이미 끝난 날짜인지 확인 (중복 집계 방지용) */
  async hasAggregateForDate(params) { throw new Error('not implemented'); }

  /**
   * beforeDateStr(YYYY-MM-DD) 보다 이전 날짜의 raw 메시지/리액션/보이스 로그를 전부 삭제.
   * dailyAggregate 로 이미 집계된 뒤라 원문이 필요 없어진 raw 로그를 정리해서
   * 저장공간을 아끼기 위한 용도 (config.js 의 RAW_LOG_RETENTION_DAYS 참고).
   * @param {{ guildId: string, beforeDateStr: string }} params
   * @returns {Promise<{ deletedMessages: number, deletedReactions: number, deletedVoiceSessions: number }>}
   */
  async pruneRawLogsBefore(params) { throw new Error('not implemented'); }

  // ---------- 통계 수집 거부(opt-out) ----------

  /** @param {{ guildId: string, userId: string }} params */
  async isOptedOut(params) { throw new Error('not implemented'); }

  /** @param {{ guildId: string, userId: string, optedOut: boolean }} params */
  async setOptOut(params) { throw new Error('not implemented'); }

  // ---------- 길드별 설정 (자동 월간/연간 리포트를 보낼 채널 등) ----------

  /** @param {{ guildId: string, config: { reportChannelId?: string } }} params 기존 설정에 merge 됨 */
  async saveGuildConfig(params) { throw new Error('not implemented'); }

  /** @param {{ guildId: string }} params @returns {Promise<{ reportChannelId?: string }|null>} */
  async getGuildConfig(params) { throw new Error('not implemented'); }
}

function getAdapter() {
  const provider = (process.env.DB_PROVIDER || 'memory').toLowerCase();

  switch (provider) {
    case 'memory': {
      const MemoryStore = require('./memoryStore');
      return new MemoryStore();
    }
    case 'firebase': {
      const FirebaseAdapter = require('./firebaseAdapter');
      return new FirebaseAdapter();
    }
    default:
      throw new Error(`알 수 없는 DB_PROVIDER: ${provider}`);
  }
}

module.exports = { DBAdapter, getAdapter };
