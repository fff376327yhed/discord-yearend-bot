const fs = require('fs');
const path = require('path');
const { DBAdapter } = require('./adapter');

const DATA_DIR = path.join(__dirname, '..', 'data');
const RAW_FILE = path.join(DATA_DIR, 'raw-logs.json');
const AGG_FILE = path.join(DATA_DIR, 'daily-aggregates.json');
const OPTOUT_FILE = path.join(DATA_DIR, 'opt-outs.json');
const GUILD_CONFIG_FILE = path.join(DATA_DIR, 'guild-configs.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`[memoryStore] ${file} 읽기 실패, 빈 상태로 시작:`, e.message);
    return fallback;
  }
}

function saveJson(file, data) {
  ensureDataDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

/** 타임스탬프(ms) -> 'YYYY-MM-DD' (서버 로컬 타임존 기준) */
function dateStrOf(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * DB_PROVIDER=memory 일 때 쓰이는 임시 구현체.
 * 실제로는 로컬 JSON 파일에 그대로 쌓기 때문에, 서버 1~2개 소규모 테스트에는 충분하지만
 * 메시지가 많아지면 (수만 건 이상) 느려짐 -> 그 전에 Firebase 등 실제 DB로 교체 권장.
 */
class MemoryStore extends DBAdapter {
  constructor() {
    super();
    this.raw = loadJson(RAW_FILE, { messages: [], reactions: [], voiceSessions: [] });
    this.aggregates = loadJson(AGG_FILE, []); // dailyAggregate 레코드 배열
    this.optOuts = loadJson(OPTOUT_FILE, []); // `${guildId}_${userId}` 문자열 배열
    this.guildConfigs = loadJson(GUILD_CONFIG_FILE, {}); // guildId -> config 객체
  }

  _persistRaw() { saveJson(RAW_FILE, this.raw); }
  _persistAgg() { saveJson(AGG_FILE, this.aggregates); }
  _persistOptOuts() { saveJson(OPTOUT_FILE, this.optOuts); }
  _persistGuildConfigs() { saveJson(GUILD_CONFIG_FILE, this.guildConfigs); }

  async saveMessage(message) {
    this.raw.messages.push(message);
    this._persistRaw();
  }

  async markMessageDeleted({ messageId, guildId }) {
    const m = this.raw.messages.find((x) => x.messageId === messageId && x.guildId === guildId);
    if (m) {
      m.deleted = true;
      this._persistRaw();
    }
  }

  async markMessageEdited({ messageId, guildId, newContent, editedAt }) {
    const m = this.raw.messages.find((x) => x.messageId === messageId && x.guildId === guildId);
    if (m) {
      m.content = newContent;
      m.editedCount = (m.editedCount || 0) + 1;
      m.lastEditedAt = editedAt;
      this._persistRaw();
    }
  }

  async saveReaction(reaction) {
    this.raw.reactions.push(reaction);
    this._persistRaw();
  }

  async saveVoiceSession(session) {
    this.raw.voiceSessions.push(session);
    this._persistRaw();
  }

  async getRawLogsForDate({ guildId, dateStr }) {
    return {
      messages: this.raw.messages.filter((m) => m.guildId === guildId && dateStrOf(m.createdAt) === dateStr),
      reactions: this.raw.reactions.filter((r) => r.guildId === guildId && dateStrOf(r.at) === dateStr),
      voiceSessions: this.raw.voiceSessions.filter((v) => v.guildId === guildId && dateStrOf(v.joinedAt) === dateStr),
    };
  }

  async saveDailyAggregate(aggregate) {
    const idx = this.aggregates.findIndex(
      (a) => a.guildId === aggregate.guildId && a.userId === aggregate.userId && a.dateStr === aggregate.dateStr
    );
    if (idx >= 0) this.aggregates[idx] = aggregate;
    else this.aggregates.push(aggregate);
    this._persistAgg();
  }

  async getDailyAggregates({ guildId, userId, startDateStr, endDateStr }) {
    return this.aggregates.filter((a) => {
      if (a.guildId !== guildId) return false;
      if (userId && a.userId !== userId) return false;
      return a.dateStr >= startDateStr && a.dateStr <= endDateStr;
    });
  }

  async hasAggregateForDate({ guildId, dateStr }) {
    return this.aggregates.some((a) => a.guildId === guildId && a.dateStr === dateStr);
  }

  async pruneRawLogsBefore({ guildId, beforeDateStr }) {
    const before = (ts) => dateStrOf(ts) < beforeDateStr;

    const keepMessages = [];
    let deletedMessages = 0;
    for (const m of this.raw.messages) {
      if (m.guildId === guildId && before(m.createdAt)) deletedMessages += 1;
      else keepMessages.push(m);
    }

    const keepReactions = [];
    let deletedReactions = 0;
    for (const r of this.raw.reactions) {
      if (r.guildId === guildId && before(r.at)) deletedReactions += 1;
      else keepReactions.push(r);
    }

    const keepVoice = [];
    let deletedVoiceSessions = 0;
    for (const v of this.raw.voiceSessions) {
      if (v.guildId === guildId && before(v.joinedAt)) deletedVoiceSessions += 1;
      else keepVoice.push(v);
    }

    this.raw.messages = keepMessages;
    this.raw.reactions = keepReactions;
    this.raw.voiceSessions = keepVoice;
    this._persistRaw();

    return { deletedMessages, deletedReactions, deletedVoiceSessions };
  }

  async isOptedOut({ guildId, userId }) {
    return this.optOuts.includes(`${guildId}_${userId}`);
  }

  async setOptOut({ guildId, userId, optedOut }) {
    const key = `${guildId}_${userId}`;
    const has = this.optOuts.includes(key);
    if (optedOut && !has) this.optOuts.push(key);
    if (!optedOut && has) this.optOuts = this.optOuts.filter((k) => k !== key);
    this._persistOptOuts();
  }

  async saveGuildConfig({ guildId, config }) {
    this.guildConfigs[guildId] = { ...(this.guildConfigs[guildId] || {}), ...config };
    this._persistGuildConfigs();
  }

  async getGuildConfig({ guildId }) {
    return this.guildConfigs[guildId] || null;
  }
}

module.exports = MemoryStore;
