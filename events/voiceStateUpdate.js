const { Events } = require('discord.js');
const { MAX_VOICE_SESSION_MINUTES } = require('../config');

// 프로세스 메모리에만 있는 "현재 접속 중" 세션 추적용.
// 봇이 재시작되면 이 Map 은 초기화되므로, 재시작 시점에 접속 중이던 세션은 유실됨(정상 종료시엔 문제 없음).
// key: `${guildId}:${userId}` -> { channelId, joinedAt }
const activeSessions = new Map();

function key(guildId, userId) {
  return `${guildId}:${userId}`;
}

async function closeSession(db, guildId, userId, channelId, joinedAt, leftAt) {
  let durationSec = Math.round((leftAt - joinedAt) / 1000);
  const maxSec = MAX_VOICE_SESSION_MINUTES * 60;
  if (durationSec > maxSec) durationSec = maxSec; // 비정상적으로 긴 세션 방지(봇 재시작 등으로 leave 이벤트를 놓친 경우 대비)
  if (durationSec <= 0) return;

  await db.saveVoiceSession({ guildId, channelId, userId, joinedAt, leftAt, durationSec });
}

module.exports = {
  name: Events.VoiceStateUpdate,
  async execute(oldState, newState, db) {
    const user = newState.member?.user ?? oldState.member?.user;
    if (!user || user.bot) return;
    const guildId = newState.guild.id;
    const userId = user.id;
    const k = key(guildId, userId);

    const wasIn = oldState.channelId;
    const nowIn = newState.channelId;

    if (!wasIn && nowIn) {
      // 새로 입장
      activeSessions.set(k, { channelId: nowIn, joinedAt: Date.now() });
      return;
    }

    if (wasIn && !nowIn) {
      // 완전히 퇴장
      const session = activeSessions.get(k);
      activeSessions.delete(k);
      if (session) await closeSession(db, guildId, userId, session.channelId, session.joinedAt, Date.now());
      return;
    }

    if (wasIn && nowIn && wasIn !== nowIn) {
      // 채널 이동: 이전 채널 세션 닫고 새 채널 세션 시작
      const session = activeSessions.get(k);
      const now = Date.now();
      if (session) await closeSession(db, guildId, userId, session.channelId, session.joinedAt, now);
      activeSessions.set(k, { channelId: nowIn, joinedAt: now });
    }
  },
};
