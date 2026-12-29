require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { REST, Routes } = require('discord.js');

const commandsDir = path.join(__dirname, 'commands');
const commands = fs
  .readdirSync(commandsDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => require(path.join(commandsDir, f)).data.toJSON());

const rest = new REST().setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    const { DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;
    if (!DISCORD_CLIENT_ID) throw new Error('DISCORD_CLIENT_ID 가 .env 에 설정되어 있지 않습니다.');

    if (DISCORD_GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: commands });
      console.log(`[deploy-commands] 길드(${DISCORD_GUILD_ID}) 전용으로 ${commands.length}개 명령어 등록 완료 (즉시 반영)`);
    } else {
      await rest.put(Routes.applicationCommands(DISCORD_CLIENT_ID), { body: commands });
      console.log(`[deploy-commands] 전역으로 ${commands.length}개 명령어 등록 완료 (반영까지 최대 1시간 소요될 수 있음)`);
    }
  } catch (err) {
    console.error('[deploy-commands] 등록 실패:', err);
  }
})();
