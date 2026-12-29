const {
  SlashCommandBuilder, PermissionFlagsBits, AttachmentBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require('discord.js');
const dayjs = require('dayjs');
const { runBackfill, formatBackfillProgress } = require('../lib/historyBackfill');
const { buildDailyMessageCsv } = require('../lib/dailyCsv');

const REFRESH_BUTTON_ID = 'backfill-refresh';
const MIN_EDIT_INTERVAL_MS = 8000; // 너무 잦은 메시지 수정으로 레이트리밋 걸리지 않도록 최소 간격

const data = new SlashCommandBuilder()
  .setName('과거기록백필')
  .setDescription('서버가 생긴 날부터 지금까지 과거 메시지를 모두 긁어와 일별 메시지 수를 집계합니다 (관리자 전용)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

function refreshButtonRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(REFRESH_BUTTON_ID).setLabel('🔄 새로고침').setStyle(ButtonStyle.Secondary)
  );
}

function progressText(progress) {
  if (!progress) return '진행 상황 정보가 없어요.';
  return `⏳ 백필 진행 중 — ${progress.phaseLabel}: **${progress.percent}%**\n${progress.detail}`;
}

async function sendDailyReport(channel, db, guild) {
  const startDateStr = dayjs(guild.createdAt).format('YYYY-MM-DD');
  const endDateStr = dayjs().format('YYYY-MM-DD');

  const aggregates = await db.getDailyAggregates({ guildId: guild.id, userId: null, startDateStr, endDateStr });
  const csv = buildDailyMessageCsv(aggregates, startDateStr, endDateStr);
  const totalMessages = aggregates.reduce((acc, a) => acc + (a.messageCount || 0), 0);
  const totalDays = dayjs(endDateStr).diff(dayjs(startDateStr), 'day') + 1;
  const avgPerDay = Math.round(totalMessages / totalDays);

  const file = new AttachmentBuilder(Buffer.from(csv, 'utf8'), { name: `daily-messages-${guild.id}.csv` });
  const content = [
    `📅 **${guild.name}** 서버 전체 기간(${startDateStr} ~ ${endDateStr}, ${totalDays}일) 일별 메시지 집계입니다.`,
    `총 메시지 **${totalMessages.toLocaleString('ko-KR')}개** · 일 평균 **${avgPerDay.toLocaleString('ko-KR')}개**`,
    '날짜별 상세 수치는 첨부된 CSV 파일에서 확인하세요.',
  ].join('\n');

  await channel.send({ content, files: [file], flags: MessageFlags.SuppressNotifications });
}

async function execute(interaction, db) {
  await interaction.deferReply();
  const guild = interaction.guild;

  const existingConfig = await db.getGuildConfig({ guildId: guild.id });
  const existingBackfill = existingConfig?.backfill;

  if (existingBackfill?.status === 'done') {
    await interaction.editReply('이미 백필이 완료돼있어서, 최신 집계로 바로 리포트를 보내드릴게요.');
    await sendDailyReport(interaction.channel, db, guild);
    return;
  }

  await interaction.editReply(
    existingBackfill
      ? '⏳ 이전에 중단된 백필을 이어서 진행합니다. 진행 상황은 아래 메시지로 올라가요 (무음 알림).'
      : '⏳ 과거 기록 백필을 시작합니다. 진행 상황은 아래 메시지로 올라가요 (무음 알림). 리액션/음성채팅/스레드 기록은 디스코드 API 한계로 포함되지 않습니다.'
  );

  const progressMsg = await interaction.channel.send({
    content: '⏳ 백필 준비 중... (0%)',
    components: [refreshButtonRow()],
    flags: MessageFlags.SuppressNotifications,
  });

  let lastEditAt = 0;
  const onProgress = (progress) => {
    const now = Date.now();
    if (now - lastEditAt < MIN_EDIT_INTERVAL_MS) return;
    lastEditAt = now;
    progressMsg.edit({ content: progressText(progress), components: [refreshButtonRow()] }).catch(() => {});
  };

  runBackfill({ db, guild, onProgress })
    .then(async (result) => {
      if (result.status === 'paused') {
        await progressMsg.edit({
          content: `⏸️ 백필이 일시 중단됐어요 (사유: ${result.reason}). 같은 명령어(\`/과거기록백필\`)를 다시 실행하면 중단된 지점부터 이어서 진행됩니다. (Firestore 무료 할당량 초과라면 태평양시 자정에 리셋되니 내일 다시 시도해보세요)`,
          components: [],
        }).catch(() => {});
        return;
      }
      await progressMsg.edit({ content: '✅ 과거 메시지 백필 + 집계가 모두 끝났습니다!', components: [] }).catch(() => {});
      await sendDailyReport(interaction.channel, db, guild);
    })
    .catch(async (e) => {
      console.error('[backfillHistory] 처리 중 예상치 못한 오류:', e);
      await progressMsg.edit({
        content: '❌ 백필 도중 예상치 못한 오류가 발생했어요. 콘솔 로그를 확인해주세요. 같은 명령어로 다시 실행하면 중단된 지점부터 재시도합니다.',
        components: [],
      }).catch(() => {});
    });
}

/** 새로고침 버튼 클릭 처리 — events/interactionCreate.js 에서 호출 */
async function handleRefreshButton(interaction, db) {
  const config = await db.getGuildConfig({ guildId: interaction.guild.id });
  const progress = formatBackfillProgress(config?.backfill);

  if (!progress) {
    await interaction.reply({ content: '진행 중인 백필 정보를 찾을 수 없어요.', ephemeral: true });
    return;
  }

  const isDone = config.backfill.status === 'done';
  await interaction.update({
    content: isDone ? '✅ 백필이 완료된 상태입니다.' : progressText(progress),
    components: isDone ? [] : [refreshButtonRow()],
  });
}

module.exports = { data, execute, REFRESH_BUTTON_ID, handleRefreshButton };
