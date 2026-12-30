require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const { getAdapter } = require('./db/adapter');
const { scheduleDailyRollup } = require('./lib/aggregator');
const { scheduleAutoReports } = require('./lib/autoReport');

const db = getAdapter();

// ---- 프로세스 전체가 죽지 않도록 하는 안전망 ----
// Firestore 클라이언트 내부에서 우리 try/catch 범위 밖으로 'error' 이벤트가 튀는 경우가 있음
// (예: 할당량 초과 재시도가 다 실패했을 때). Node 기본 동작은 이런 걸 만나면 프로세스를 통째로
// 종료시키는데, 상시구동 봇은 그보다는 "에러 로그만 남기고 계속 동작"하는 게 훨씬 나음.
process.on('unhandledRejection', (reason) => {
  console.error('[index] 처리되지 않은 Promise 거부(unhandledRejection):', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[index] 처리되지 않은 예외(uncaughtException) — 봇은 계속 실행됩니다:', err);
});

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
