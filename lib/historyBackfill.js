const { ChannelType, PermissionsBitField } = require('discord.js');
const { extractEmojis } = require('./emojiUtil');
const { categorizeAttachments, hasGifLink } = require('./mediaUtil');
const { rollupGuildDate } = require('./aggregator');
const quotaGuard = require('./quotaGuard');

/**
 * 과거 메시지 백필은 아래와 같은 한계를 가집니다 (README 참고):
 * - 리액션/음성채팅 기록은 백필하지 않음 (디스코드 API가 과거 리액션 이력, 음성 입퇴장 이력을 제공하지 않음)
 * - 스레드(쓰레드) 메시지는 포함하지 않음 (일반 텍스트 채널만)
 * - 봇 메시지는 실시간 수집과 동일하게 제외
 * 그래서 백필로 채워지는 통계는 메시지 수/글자수/채널별 비중/미디어(사진·GIF·영상)/단어 빈도 정도입니다.
 */

function countWords(content) {
  if (!content) return 0;
  return content.trim().split(/\s+/).filter(Boolean).length;
}

function dateStrOf(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toSavedMessage(message, guildId) {
  const { customEmojis, unicodeEmojis } = extractEmojis(message.content);
  const attachmentTypes = [...message.attachments.values()].map((a) => a.contentType || 'unknown');
  const mediaCounts = categorizeAttachments(attachmentTypes);
  if (hasGifLink(message.content)) mediaCounts.gif += 1;

  return {
    messageId: message.id,
    guildId,
    channelId: message.channel.id,
    authorId: message.author.id,
    content: message.content || '',
    charCount: (message.content || '').length,
    wordCount: countWords(message.content),
    createdAt: message.createdTimestamp,
    hasAttachment: message.attachments.size > 0,
    attachmentTypes,
    imageCount: mediaCounts.image,
    gifCount: mediaCounts.gif,
    videoCount: mediaCounts.video,
    mentions: [...message.mentions.users.keys()],
    // 백필은 메시지 수가 많아 API 호출을 아끼기 위해 fetchReference() 대신
    // 메시지 객체에 이미 포함된 정보만 사용 (답장 대상이 항상 잡히진 않을 수 있음)
    replyToUserId: message.mentions.repliedUser?.id ?? null,
    customEmojis,
    unicodeEmojis,
    deleted: false,
    editedCount: 0,
  };
}

async function saveProgress(db, guildId, backfill) {
  await db.saveGuildConfig({ guildId, config: { backfill } });
}

/**
 * 영속 저장된 backfill 상태(guildConfig.backfill)를 사람이 읽을 수 있는 진행률 텍스트로 변환.
 * 실행 중(onProgress 콜백)과 "새로고침" 버튼(저장된 최신 상태 읽기) 양쪽에서 공용으로 씀.
 * @returns {{ percent: number, phaseLabel: string, detail: string } | null} backfill 이 없으면 null
 */
function formatBackfillProgress(backfill) {
  if (!backfill) return null;

  if (backfill.status === 'done') {
    return { percent: 100, phaseLabel: '완료', detail: '백필이 모두 끝났습니다.' };
  }

  if (backfill.status === 'rolling_up') {
    const total = backfill.distinctDates?.length || 0;
    const doneIdx = total > 0 ? backfill.distinctDates.indexOf(backfill.lastRolledUpDate) + 1 : 0;
    const percent = total > 0 ? Math.round((doneIdx / total) * 100) : 0;
    return {
      percent,
      phaseLabel: '일별 집계',
      detail: `집계 ${doneIdx}/${total}일${backfill.lastRolledUpDate ? ` (최근: ${backfill.lastRolledUpDate})` : ''}`,
    };
  }

  // status === 'fetching'
  const total = backfill.totalChannels || (backfill.channelQueue?.length || 0) + (backfill.currentChannelId ? 1 : 0);
  const done = backfill.channelsCompleted || 0;
  const percent = total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
  return {
    percent,
    phaseLabel: '메시지 수집',
    detail: `채널 ${done}/${total} 완료 · 누적 메시지 ${(backfill.processedMessages || 0).toLocaleString('ko-KR')}개`,
  };
}

/**
 * 서버 생성일부터 지금까지 모든 일반 텍스트 채널의 메시지를 긁어와 저장하고,
 * 그 날짜들에 대해 집계(dailyAggregate)까지 돌림.
 * 도중에 에러(Firestore 할당량 초과 등)가 나면 진행 상황을 guildConfig.backfill 에 저장하고 멈추며,
 * 같은 길드에 대해 다시 호출하면 멈춘 지점부터 이어서 진행함.
 * @param {{ db: object, guild: import('discord.js').Guild, onProgress?: (p: ReturnType<typeof formatBackfillProgress>) => void }} params
 * @returns {Promise<{ status: 'done' } | { status: 'paused', reason: string }>}
 */
async function runBackfill({ db, guild, onProgress }) {
  const guildId = guild.id;
  let backfill = (await db.getGuildConfig({ guildId }))?.backfill;

  if (!backfill || backfill.status === 'done') {
    const channelQueue = guild.channels.cache
      .filter((c) => c.type === ChannelType.GuildText)
      .map((c) => c.id);
    backfill = {
      status: 'fetching',
      channelQueue,
      currentChannelId: null,
      lastMessageId: null,
      distinctDates: [],
      totalChannels: channelQueue.length,
      channelsCompleted: 0,
      processedMessages: 0,
      startedAt: Date.now(),
    };
  }

  const distinctDates = new Set(backfill.distinctDates || []);
  const report = () => onProgress?.(formatBackfillProgress(backfill));

  try {
    if (backfill.status === 'fetching') {
      report();
      while (backfill.channelQueue.length > 0 || backfill.currentChannelId) {
        if (!backfill.currentChannelId) {
          backfill.currentChannelId = backfill.channelQueue.shift();
          backfill.lastMessageId = null;
        }

        const channel = guild.channels.cache.get(backfill.currentChannelId);
        if (!channel) {
          backfill.currentChannelId = null;
          backfill.channelsCompleted = (backfill.channelsCompleted || 0) + 1;
          continue; // 그 사이 삭제된 채널 — 건너뜀
        }

        const me = guild.members.me;
        const perms = channel.permissionsFor(me);
        const canRead = perms?.has(PermissionsBitField.Flags.ViewChannel) && perms?.has(PermissionsBitField.Flags.ReadMessageHistory);
        if (!canRead) {
          backfill.currentChannelId = null; // 권한 없는 채널은 조용히 건너뜀
          backfill.channelsCompleted = (backfill.channelsCompleted || 0) + 1;
          continue;
        }

        // eslint-disable-next-line no-constant-condition
        while (true) {
          const batch = await channel.messages.fetch({ limit: 100, before: backfill.lastMessageId ?? undefined });
          if (batch.size === 0) {
            backfill.currentChannelId = null;
            backfill.lastMessageId = null;
            backfill.channelsCompleted = (backfill.channelsCompleted || 0) + 1;
            break;
          }

          let savedThisBatch = 0;
          for (const message of batch.values()) {
            if (message.author.bot) continue;
            const saved = toSavedMessage(message, guildId);
            await db.saveMessage(saved);
            distinctDates.add(dateStrOf(saved.createdAt));
            savedThisBatch += 1;
          }

          backfill.lastMessageId = batch.last().id;
          backfill.distinctDates = [...distinctDates];
          backfill.processedMessages = (backfill.processedMessages || 0) + savedThisBatch;
          await saveProgress(db, guildId, backfill); // 100개 단위 체크포인트 저장 (중간에 멈춰도 여기서부터 재개)
          report();

          if (quotaGuard.isNearLimit('writes')) {
            throw new Error(`Firestore 하루 쓰기 안전 한도 근접 (${JSON.stringify(quotaGuard.getUsage().counts)}) — 다음 실행 시 이어서 진행`);
          }
        }
        report();
      }

      backfill.status = 'rolling_up';
      backfill.distinctDates = [...distinctDates];
      await saveProgress(db, guildId, backfill);
      report();
    }

    if (backfill.status === 'rolling_up') {
      for (const dateStr of backfill.distinctDates) {
        if (quotaGuard.isNearLimit('reads') || quotaGuard.isNearLimit('writes')) {
          throw new Error(`Firestore 하루 읽기/쓰기 안전 한도 근접 (${JSON.stringify(quotaGuard.getUsage().counts)}) — 다음 실행 시 이어서 진행`);
        }
        const already = await db.hasAggregateForDate({ guildId, dateStr });
        if (!already) await rollupGuildDate(db, guildId, dateStr);
        backfill.lastRolledUpDate = dateStr;
        await saveProgress(db, guildId, backfill);
        report();
      }

      backfill.status = 'done';
      backfill.completedAt = Date.now();
      await saveProgress(db, guildId, backfill);
    }

    return { status: 'done' };
  } catch (e) {
    await saveProgress(db, guildId, backfill).catch(() => {});
    return { status: 'paused', reason: e.message || String(e) };
  }
}

module.exports = { runBackfill, formatBackfillProgress };
