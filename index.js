require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const { getAdapter } = require('./db/adapter');
const { scheduleDailyRollup } = require('./lib/aggregator');
const { scheduleAutoReports } = require('./lib/autoReport');

const db = getAdapter();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,       // 개발자 포털에서 Message Content Intent 켜야 동작함
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,         // 닉네임/멤버 해석용 (Server Members Intent 도 켜야 함)
  ],
  partials: [Partials.Message, Partials.Reaction, Partials.User],
});

// ---- 슬래시 명령어 로드 ----
client.commands = new Collection();
const commandsDir = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsDir).filter((f) => f.endsWith('.js'))) {
  const command = require(path.join(commandsDir, file));
  client.commands.set(command.data.name, command);
}

// ---- 이벤트 로드 ----
// 모든 이벤트 핸들러는 (…이벤트고유인자들, db) 형태로 호출됨 — db 는 여기서 한 번만 주입
const eventsDir = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsDir).filter((f) => f.endsWith('.js'))) {
  const event = require(path.join(eventsDir, file));
  const handler = (...args) => event.execute(...args, db);
  if (event.once) client.once(event.name, handler);
  else client.on(event.name, handler);
}

client.once('ready', (c) => {
  console.log(`[index] 로그인 완료: ${c.user.tag}`);
  scheduleDailyRollup(client, db);
  scheduleAutoReports(client, db);
});

client.login(process.env.DISCORD_TOKEN);
