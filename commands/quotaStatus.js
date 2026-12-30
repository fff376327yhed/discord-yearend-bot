const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const quotaGuard = require('../lib/quotaGuard');

const data = new SlashCommandBuilder()
  .setName('사용량확인')
  .setDescription('오늘 Firestore 읽기/쓰기/삭제 사용량과 안전 한도를 확인합니다 (관리자 전용)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

function fmt(n) {
  return Number(n || 0).toLocaleString('ko-KR');
}

async function execute(interaction) {
  const usage = quotaGuard.getUsage();

  const line = (label, count, limit) => {
    const pct = limit > 0 ? Math.round((count / limit) * 100) : 0;
    return `${label}: **${fmt(count)}** / ${fmt(limit)} (${pct}%)`;
  };

  const content = [
    `📊 오늘(${usage.dateStr}) Firestore 사용량 — *이 봇 프로세스가 켜진 이후로만 집계됨, 재시작하면 0부터 다시 셈*`,
    line('쓰기', usage.counts.writes, usage.limits.writes),
    line('읽기', usage.counts.reads, usage.limits.reads),
    line('삭제', usage.counts.deletes, usage.limits.deletes),
    '',
    '한도에 가까워지면 야간 집계/정리, 과거기록백필이 자동으로 멈췄다가 다음 기회에 이어서 진행됩니다.',
  ].join('\n');

  await interaction.reply({ content, ephemeral: true });
}

module.exports = { data, execute };
