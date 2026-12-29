const { DBAdapter } = require('./adapter');
const FirebaseAdapter = require('./firebaseAdapter');
const MemoryStore = require('./memoryStore');

/**
 * DB_PROVIDER=both : 저장/삭제는 Firestore 와 로컬 JSON(data/) 양쪽에, 조회는 Firestore 에서만.
 */
class DualAdapter extends DBAdapter {
  constructor() {
    super();
    this.primary = new FirebaseAdapter();
    this.local = new MemoryStore();
  }

  // 양쪽에 모두 시도. 로컬 실패는 로그만 남기고, Firestore 실패는 그대로 던짐
  async _writeBoth(method, arg) {
    const [primary, local] = await Promise.allSettled([this.primary[method](arg), this.local[method](arg)]);
    if (local.status === 'rejected') console.error(`[dualAdapter] 로컬 ${method} 실패:`, local.reason);
    if (primary.status === 'rejected') throw primary.reason;
    return primary.value;
  }

  saveMessage(message) { return this._writeBoth('saveMessage', message); }
  markMessageDeleted(info) { return this._writeBoth('markMessageDeleted', info); }
  markMessageEdited(info) { return this._writeBoth('markMessageEdited', info); }
  saveReaction(reaction) { return this._writeBoth('saveReaction', reaction); }
  saveVoiceSession(session) { return this._writeBoth('saveVoiceSession', session); }
  saveDailyAggregate(aggregate) { return this._writeBoth('saveDailyAggregate', aggregate); }
  pruneRawLogsBefore(params) { return this._writeBoth('pruneRawLogsBefore', params); }
  saveGuildConfig(params) { return this._writeBoth('saveGuildConfig', params); }

  getRawLogsForDate(params) { return this.primary.getRawLogsForDate(params); }
  getDailyAggregates(params) { return this.primary.getDailyAggregates(params); }
  hasAggregateForDate(params) { return this.primary.hasAggregateForDate(params); }
  getGuildConfig(params) { return this.primary.getGuildConfig(params); }
}

module.exports = DualAdapter;
