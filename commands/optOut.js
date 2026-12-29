const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('통계수집')
  .setDescription('연말정산 봇의 내 활동 데이터 수집 여부를 설정합니다')
  .addStringOption((opt) =>
    opt.setName('설정')
      .setDescription('수집 허용/거부')
      .setRequired(true)
      .addChoices(
        { name: '거부 (지금부터 내 메시지는 저장되지 않음)', value: 'optout' },
        { name: '허용 (다시 수집 시작)', value: 'optin' },
      ));

async function execute(interaction, db) {
  const choice = interaction.options.getString('설정', true);
  const optedOut = choice === 'optout';
  await db.setOptOut({ guildId: interaction.guild.id, userId: interaction.user.id, optedOut });

  await interaction.reply({
    content: optedOut
      ? '✅ 지금부터 이 서버에서 회원님의 메시지는 연말정산 통계에 저장되지 않습니다. (이미 저장된 과거 기록은 그대로 남아있어요 — 과거 기록 삭제는 서버 관리자에게 문의해주세요)'
      : '✅ 통계 수집에 다시 동의하셨습니다. 지금부터 활동이 저장됩니다.',
    ephemeral: true,
  });
}

module.exports = { data, execute };
