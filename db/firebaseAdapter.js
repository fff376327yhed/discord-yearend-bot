const admin = require('firebase-admin');
const dayjs = require('dayjs');
const { DBAdapter } = require('./adapter');
const { FIRESTORE_DELETE_BATCH_SIZE } = require('../config');

/**
 * Firestore 컬렉션 구조
 *
 *   messages/{guildId}_{messageId}
 *   reactions/{autoId}
 *   voiceSessions/{autoId}
 *   dailyAggregates/{guildId}_{userId}_{dateStr}   <- 결정적(deterministic) ID라서 그대로 upsert(merge) 가능
 *   optOuts/{guildId}_{userId}                      <- 문서가 존재하면 "통계 수집 거부" 상태
 *   guildConfigs/{guildId}                          <- 길드별 설정 (자동 리포트 채널 등)
 *
 * 처음 실행 시 "FAILED_PRECONDITION: The query requires an index" 에러가 나면,
 * 에러 메시지 안에 색인을 바로 만들 수 있는 링크가 포함되어 있습니다. 그 링크 클릭 -> 색인 생성 -> 1~2분
 * 기다렸다가 다시 실행하면 해결됩니다 (Firestore가 복합 색인이 필요한 쿼리를 감지하면 항상 이렇게 안내함).
 */

function initFirebaseApp() {
  if (admin.apps.length) return admin.app();

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // Railway 등 대시보드에 여러 줄 값을 넣으면 \n 이 문자 그대로("\\n") 들어오는 경우가 많아서 복원해줌
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      'Firebase 서비스 계정 정보(FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)가 .env 에 없습니다.'
    );
  }

  return admin.initializeApp({
    credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
  });
}

function dayRangeMs(dateStr) {
  const start = dayjs(dateStr).startOf('day').valueOf();
  const end = dayjs(dateStr).endOf('day').valueOf();
  return { start, end };
}

/** snapshot(QuerySnapshot) 을 FIRESTORE_DELETE_BATCH_SIZE 단위로 끊어서 배치 삭제 */
async function batchDeleteSnapshot(db, snapshot) {
  const docs = snapshot.docs;
  let deleted = 0;
  for (let i = 0; i < docs.length; i += FIRESTORE_DELETE_BATCH_SIZE) {
    const chunk = docs.slice(i, i + FIRESTORE_DELETE_BATCH_SIZE);
    const batch = db.batch();
    for (const doc of chunk) batch.delete(doc.ref);
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

class FirebaseAdapter extends DBAdapter {
  constructor() {
    super();
    initFirebaseApp();
    this.db = admin.firestore();
  }

  async saveMessage(message) {
    const id = `${message.guildId}_${message.messageId}`;
    await this.db.collection('messages').doc(id).set(message);
  }

  async markMessageDeleted({ messageId, guildId }) {
    const id = `${guildId}_${messageId}`;
    await this.db.collection('messages').doc(id).set({ deleted: true }, { merge: true });
  }

  async markMessageEdited({ messageId, guildId, newContent, editedAt }) {
    const id = `${guildId}_${messageId}`;
    await this.db.collection('messages').doc(id).set(
      { content: newContent, lastEditedAt: editedAt, editedCount: admin.firestore.FieldValue.increment(1) },
      { merge: true }
    );
  }

  async saveReaction(reaction) {
    await this.db.collection('reactions').add(reaction);
  }

  async saveVoiceSession(session) {
    await this.db.collection('voiceSessions').add(session);
  }

  async getRawLogsForDate({ guildId, dateStr }) {
    const { start, end } = dayRangeMs(dateStr);

    const [msgSnap, reactSnap, voiceSnap] = await Promise.all([
      this.db.collection('messages')
        .where('guildId', '==', guildId)
        .where('createdAt', '>=', start).where('createdAt', '<=', end)
        .get(),
      this.db.collection('reactions')
        .where('guildId', '==', guildId)
        .where('at', '>=', start).where('at', '<=', end)
        .get(),
      this.db.collection('voiceSessions')
        .where('guildId', '==', guildId)
        .where('joinedAt', '>=', start).where('joinedAt', '<=', end)
        .get(),
    ]);

    return {
      messages: msgSnap.docs.map((d) => d.data()),
      reactions: reactSnap.docs.map((d) => d.data()),
      voiceSessions: voiceSnap.docs.map((d) => d.data()),
    };
  }

  async saveDailyAggregate(aggregate) {
    const id = `${aggregate.guildId}_${aggregate.userId}_${aggregate.dateStr}`;
    await this.db.collection('dailyAggregates').doc(id).set(aggregate);
  }

  async getDailyAggregates({ guildId, userId, startDateStr, endDateStr }) {
    let query = this.db.collection('dailyAggregates')
      .where('guildId', '==', guildId)
      .where('dateStr', '>=', startDateStr)
      .where('dateStr', '<=', endDateStr);
    if (userId) query = query.where('userId', '==', userId);

    const snap = await query.get();
    return snap.docs.map((d) => d.data());
  }

  async hasAggregateForDate({ guildId, dateStr }) {
    const snap = await this.db.collection('dailyAggregates')
      .where('guildId', '==', guildId)
      .where('dateStr', '==', dateStr)
      .limit(1)
      .get();
    return !snap.empty;
  }

  async pruneRawLogsBefore({ guildId, beforeDateStr }) {
    const cutoff = dayjs(beforeDateStr).startOf('day').valueOf();

    const [msgSnap, reactSnap, voiceSnap] = await Promise.all([
      this.db.collection('messages').where('guildId', '==', guildId).where('createdAt', '<', cutoff).get(),
      this.db.collection('reactions').where('guildId', '==', guildId).where('at', '<', cutoff).get(),
      this.db.collection('voiceSessions').where('guildId', '==', guildId).where('joinedAt', '<', cutoff).get(),
    ]);

    const [deletedMessages, deletedReactions, deletedVoiceSessions] = await Promise.all([
      batchDeleteSnapshot(this.db, msgSnap),
      batchDeleteSnapshot(this.db, reactSnap),
      batchDeleteSnapshot(this.db, voiceSnap),
    ]);

    return { deletedMessages, deletedReactions, deletedVoiceSessions };
  }

  async isOptedOut({ guildId, userId }) {
    const doc = await this.db.collection('optOuts').doc(`${guildId}_${userId}`).get();
    return doc.exists;
  }

  async setOptOut({ guildId, userId, optedOut }) {
    const ref = this.db.collection('optOuts').doc(`${guildId}_${userId}`);
    if (optedOut) await ref.set({ guildId, userId, optedOutAt: Date.now() });
    else await ref.delete();
  }

  async saveGuildConfig({ guildId, config }) {
    await this.db.collection('guildConfigs').doc(guildId).set(config, { merge: true });
  }

  async getGuildConfig({ guildId }) {
    const doc = await this.db.collection('guildConfigs').doc(guildId).get();
    return doc.exists ? doc.data() : null;
  }
}

module.exports = FirebaseAdapter;
