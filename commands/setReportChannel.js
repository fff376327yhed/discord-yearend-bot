const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('연말정산채널')
  .setDescription('월간/연간 서버 전체 리포트를 자동으로 올릴 채널을 설정합니다 (관리자 전용)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub.setName('설정')
      .setDescription('자동 리포트를 올릴 채널을 지정합니다')
      .addChannelOption((opt) =>
        opt.setName('채널')
          .setDescription('리포트를 올릴 텍스트 채널')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)))
  .addSubcommand((sub) =>
    sub.setName('해제')
      .setDescription('자동 리포트 발송을 끕니다'));

async function execute(interaction, db) {
  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guild.id;

  if (sub === '해제') {
    await db.saveGuildConfig({ guildId, config: { reportChannelId: null } });
    await interaction.reply({ content: '✅ 자동 월간/연간 리포트 발송을 껐습니다.', ephemeral: true });
    return;
  }

  const channel = interaction.options.getChannel('채널', true);
  await db.saveGuildConfig({ guildId, config: { reportChannelId: channel.id } });
  await interaction.reply({
    content: `✅ 이제 매달 1일, 그리고 매년 1월 1일에 ${channel}에 서버 전체 연말정산 리포트가 자동으로 올라갑니다.`,
    ephemeral: true,
  });
}

module.exports = { data, execute };
