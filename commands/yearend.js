const { SlashCommandBuilder } = require('discord.js');
const dayjs = require('dayjs');
const { buildReport, buildServerReport, collectServerReportUserIds } = require('../lib/stats');
const { buildReportEmbed, buildServerReportEmbed } = require('../lib/embedBuilder');

const data = new SlashCommandBuilder()
  .setName('연말정산')
  .setDescription('내 디스코드 활동 통계를 뽑아줍니다')
  .addStringOption((opt) =>
    opt.setName('기간')
      .setDescription('집계할 기간을 선택하세요')
      .setRequired(true)
      .addChoices(
        { name: '이번 달', value: 'month' },
        { name: '올해', value: 'year' },
        { name: '전체 기간', value: 'all' },
      ))
  .addStringOption((opt) =>
    opt.setName('범위')
      .setDescription('개인 통계 또는 서버 전체 통계 (기본: 개인)')
      .setRequired(false)
      .addChoices(
        { name: '개인', value: 'personal' },
        { name: '서버 전체', value: 'server' },
      ))
  .addUserOption((opt) =>
    opt.setName('대상')
      .setDescription('다른 사람의 통계를 보고 싶다면 선택 (기본: 나 자신, 범위가 "서버 전체"면 무시됨)')
      .setRequired(false));

function resolvePeriod(periodValue) {
  const today = dayjs();
  if (periodValue === 'month') {
    return {
      startDateStr: today.startOf('month').format('YYYY-MM-DD'),
      endDateStr: today.format('YYYY-MM-DD'),
      label: `${today.format('YYYY년 M월')}`,
    };
  }
  if (periodValue === 'year') {
    return {
      startDateStr: today.startOf('year').format('YYYY-MM-DD'),
      endDateStr: today.format('YYYY-MM-DD'),
      label: `${today.format('YYYY년')}`,
    };
  }
  // all: 넉넉하게 10년 전부터 (raw 데이터 자체가 봇 설치 이후부터만 존재하므로 실질적으로 "전체"와 동일)
  return {
    startDateStr: today.subtract(10, 'year').format('YYYY-MM-DD'),
    endDateStr: today.format('YYYY-MM-DD'),
    label: '전체 기간',
  };
}

async function execute(interaction, db) {
  await interaction.deferReply();

  const periodValue = interaction.options.getString('기간', true);
  const scope = interaction.options.getString('범위') ?? 'personal';
  const guild = interaction.guild;
  const { startDateStr, endDateStr, label } = resolvePeriod(periodValue);

  if (scope === 'server') {
    const guildAggregates = await db.getDailyAggregates({ guildId: guild.id, userId: null, startDateStr, endDateStr });
    if (guildAggregates.length === 0) {
      await interaction.editReply(`${label} 동안 집계된 서버 활동 기록이 없어요.`);
      return;
    }
    const serverReport = buildServerReport(guildAggregates);
    const neededIds = collectServerReportUserIds(serverReport);
    if (neededIds.length) await guild.members.fetch({ user: neededIds }).catch(() => {});
    const embed = buildServerReportEmbed(serverReport, guild, { label });
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  const targetUser = interaction.options.getUser('대상') ?? interaction.user;

  const [userAggregates, guildAggregates] = await Promise.all([
    db.getDailyAggregates({ guildId: guild.id, userId: targetUser.id, startDateStr, endDateStr }),
    db.getDailyAggregates({ guildId: guild.id, userId: null, startDateStr, endDateStr }),
  ]);

  if (userAggregates.length === 0) {
    await interaction.editReply(
      `${label} 동안 집계된 활동 기록이 없어요. (봇이 아직 이 서버에서 로그를 쌓기 시작한 지 얼마 안 됐거나, 해당 기간에 활동이 없었을 수 있어요)`
    );
    return;
  }

  const report = buildReport(userAggregates, guildAggregates, targetUser.id);
  const member = await guild.members.fetch(targetUser.id);
  const embed = buildReportEmbed(report, guild, { label }, member);

  await interaction.editReply({ embeds: [embed] });
}

module.exports = { data, execute };
