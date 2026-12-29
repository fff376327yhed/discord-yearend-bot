const cron = require('node-cron');
const dayjs = require('dayjs');
const { MessageFlags } = require('discord.js');
const { AUTO_MONTHLY_REPORT_CRON, AUTO_YEARLY_REPORT_CRON } = require('../config');
const { buildServerReport, collectServerReportUserIds } = require('./stats');
const { buildServerReportEmbed } = require('./embedBuilder');

/**
 * 지난달/작년 서버 전체 리포트를 만들어서, 길드 설정(guildConfigs.reportChannelId)에
 * 지정된 채널로 자동 전송. 채널 미설정 길드는 조용히 건너뜀 (/연말정산채널 설정 으로 켤 수 있음).
 * @param {'month'|'year'} periodType
 */
async function postAutoReportForGuild(client, db, guild, periodType) {
  const config = await db.getGuildConfig({ guildId: guild.id });
  if (!config?.reportChannelId) return; // 자동 리포트 미설정 — 조용히 패스

  const channel = guild.channels.cache.get(config.reportChannelId)
    ?? await guild.channels.fetch(config.reportChannelId).catch(() => null);
  if (!channel) {
    console.error(`[autoReport] ${guild.id}: 설정된 채널(${config.reportChannelId})을 찾을 수 없음`);
    return;
  }

  const today = dayjs();
  let startDateStr, endDateStr, label;
  if (periodType === 'month') {
    const lastMonth = today.subtract(1, 'month');
    startDateStr = lastMonth.startOf('month').format('YYYY-MM-DD');
    endDateStr = lastMonth.endOf('month').format('YYYY-MM-DD');
    label = lastMonth.format('YYYY년 M월');
  } else {
    const lastYear = today.subtract(1, 'year');
    startDateStr = lastYear.startOf('year').format('YYYY-MM-DD');
    endDateStr = lastYear.endOf('year').format('YYYY-MM-DD');
    label = lastYear.format('YYYY년');
  }

  const guildAggregates = await db.getDailyAggregates({ guildId: guild.id, userId: null, startDateStr, endDateStr });
  if (guildAggregates.length === 0) return; // 해당 기간 활동 기록 없음 — 조용히 패스

  const serverReport = buildServerReport(guildAggregates);
  const neededIds = collectServerReportUserIds(serverReport);
  if (neededIds.length) await guild.members.fetch({ user: neededIds }).catch(() => {});

  const embed = buildServerReportEmbed(serverReport, guild, { label });
  await channel.send({ embeds: [embed], flags: MessageFlags.SuppressNotifications }).catch((e) => {
    console.error(`[autoReport] ${guild.id} #${channel.name} 전송 실패 (권한 확인 필요):`, e.message);
  });
}

async function postAutoReportForAllGuilds(client, db, periodType) {
  for (const guild of client.guilds.cache.values()) {
    try {
      await postAutoReportForGuild(client, db, guild, periodType);
    } catch (e) {
      console.error(`[autoReport] ${guild.id} (${periodType}) 처리 중 오류:`, e);
    }
  }
}

/** index.js 에서 호출: 월간/연간 자동 리포트 cron 등록 */
function scheduleAutoReports(client, db) {
  cron.schedule(AUTO_MONTHLY_REPORT_CRON, () => postAutoReportForAllGuilds(client, db, 'month'));
  cron.schedule(AUTO_YEARLY_REPORT_CRON, () => postAutoReportForAllGuilds(client, db, 'year'));
  console.log(
    `[autoReport] 자동 리포트 cron 등록됨 (월간: ${AUTO_MONTHLY_REPORT_CRON}, 연간: ${AUTO_YEARLY_REPORT_CRON})`
  );
}

module.exports = { postAutoReportForGuild, postAutoReportForAllGuilds, scheduleAutoReports };
