const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const FONT_FAMILY = 'Noto Sans KR';
let fontRegistered = false;
function ensureFont() {
  if (fontRegistered) return;
  GlobalFonts.registerFromPath(path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansKR.ttf'), FONT_FAMILY);
  fontRegistered = true;
}

const W = 1200;
const H = 800;

function fmt(n) {
  return Number(n || 0).toLocaleString('ko-KR');
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#1e1b3a');
  grad.addColorStop(0.5, '#2d1b4e');
  grad.addColorStop(1, '#3a1740');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 은은한 장식 원 몇 개 (너무 과하지 않게)
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(W - 80, 80, 180, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(60, H - 60, 140, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

async function drawAvatar(ctx, avatarUrl, x, y, size) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  try {
    const img = await loadImage(avatarUrl);
    ctx.drawImage(img, x, y, size, size);
  } catch {
    ctx.fillStyle = '#5865f2';
    ctx.fillRect(x, y, size, size);
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function statBlock(ctx, x, y, w, value, label) {
  drawRoundedRect(ctx, x, y, w, 150, 20);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 46px "${FONT_FAMILY}"`;
  ctx.textAlign = 'center';
  ctx.fillText(value, x + w / 2, y + 85);

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = `26px "${FONT_FAMILY}"`;
  ctx.fillText(label, x + w / 2, y + 125);
  ctx.textAlign = 'left';
}

/**
 * @param {object} report  lib/stats.js buildReport() 결과
 * @param {{ displayName: string, avatarURL: string }} userInfo
 * @param {{ label: string }} period
 * @returns {Promise<Buffer>} PNG 이미지
 */
async function renderPersonalCard(report, userInfo, period) {
  ensureFont();
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawBackground(ctx);

  // 헤더: 아바타 + 이름 + 기간
  await drawAvatar(ctx, userInfo.avatarURL, 60, 60, 120);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 42px "${FONT_FAMILY}"`;
  ctx.fillText(userInfo.displayName, 200, 115);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `28px "${FONT_FAMILY}"`;
  ctx.fillText(`${period.label} 연말정산`, 200, 155);

  // 칭호 배지 (우측 상단)
  if (report.title) {
    const badgeText = `${report.title.emoji} ${report.title.label}`;
    ctx.font = `bold 32px "${FONT_FAMILY}"`;
    const tw = ctx.measureText(badgeText).width;
    const bx = W - tw - 90;
    drawRoundedRect(ctx, bx, 70, tw + 50, 60, 30);
    ctx.fillStyle = 'rgba(255,215,0,0.18)';
    ctx.fill();
    ctx.fillStyle = '#ffd966';
    ctx.fillText(badgeText, bx + 25, 110);
  }

  // 스탯 블록 3x2
  const gridTop = 240;
  const gap = 24;
  const colW = (W - 60 * 2 - gap * 2) / 3;
  const stats = [
    [fmt(report.totalMessages) + '개', '총 메시지'],
    [fmt(report.totalChars) + '자', '총 글자수'],
    [fmt(report.longestStreakDays) + '일', '최장 연속 출석'],
    [report.mostActiveDow ? `${report.mostActiveDow}요일` : '-', '가장 활발한 요일'],
    [fmt(report.totalVoiceMinutes) + '분', '음성채팅 시간'],
    [fmt(report.totalImages + report.totalGifs + report.totalVideos) + '개', '사진·GIF·영상'],
  ];
  stats.forEach(([value, label], i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 60 + col * (colW + gap);
    const y = gridTop + row * (150 + gap);
    statBlock(ctx, x, y, colW, value, label);
  });

  // 하단 하이라이트: 최애 단어 / 최다 반응 메시지
  const bottomY = gridTop + 2 * (150 + gap) + 40;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `30px "${FONT_FAMILY}"`;
  const topWord = report.topWords?.[0]?.[0];
  if (topWord) ctx.fillText(`🔤 가장 많이 쓴 단어: "${topWord}"`, 60, bottomY);
  if (report.topReactedMessage) {
    ctx.fillText(`🔥 최다 반응 메시지: 리액션 ${fmt(report.topReactedMessage.reactionCount)}개`, 60, bottomY + 44);
  }

  // 푸터
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = `22px "${FONT_FAMILY}"`;
  ctx.textAlign = 'right';
  ctx.fillText('연말정산봇', W - 50, H - 40);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}

/**
 * @param {object} serverReport  lib/stats.js buildServerReport() 결과
 * @param {{ name: string, iconURL: string|null }} guildInfo
 * @param {(userId: string) => string} resolveName  userId -> 표시이름
 * @param {{ label: string }} period
 */
async function renderServerCard(serverReport, guildInfo, resolveName, period) {
  ensureFont();
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawBackground(ctx);

  if (guildInfo.iconURL) await drawAvatar(ctx, guildInfo.iconURL, 60, 60, 120);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 40px "${FONT_FAMILY}"`;
  ctx.fillText(guildInfo.name, 200, 115);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `28px "${FONT_FAMILY}"`;
  ctx.fillText(`${period.label} 서버 전체 연말정산`, 200, 155);

  const gridTop = 240;
  const gap = 24;
  const colW = (W - 60 * 2 - gap * 2) / 3;
  const stats = [
    [fmt(serverReport.totalMessages) + '개', '총 메시지'],
    [fmt(serverReport.totalActiveUsers) + '명', '활동한 멤버'],
    [fmt(serverReport.totalVoiceMinutes) + '분', '총 음성채팅'],
    [serverReport.mostActiveDow ? `${serverReport.mostActiveDow}요일` : '-', '가장 활발한 요일'],
    [fmt(serverReport.totalImages + serverReport.totalGifs + serverReport.totalVideos) + '개', '사진·GIF·영상'],
    [serverReport.topChannels?.[0] ? '#' + resolveName(serverReport.topChannels[0][0]) : '-', '최다 활동 채널'],
  ];
  stats.forEach(([value, label], i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 60 + col * (colW + gap);
    const y = gridTop + row * (150 + gap);
    statBlock(ctx, x, y, colW, value, label);
  });

  // 랭킹 TOP 3
  const rankTop = gridTop + 2 * (150 + gap) + 30;
  ctx.fillStyle = '#ffd966';
  ctx.font = `bold 30px "${FONT_FAMILY}"`;
  ctx.fillText('👑 메시지 랭킹', 60, rankTop);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `26px "${FONT_FAMILY}"`;
  serverReport.topUsers.slice(0, 3).forEach((u, i) => {
    ctx.fillText(`${i + 1}. ${resolveName(u.userId)} — ${fmt(u.messageCount)}개`, 60, rankTop + 42 + i * 38);
  });

  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = `22px "${FONT_FAMILY}"`;
  ctx.textAlign = 'right';
  ctx.fillText('연말정산봇', W - 50, H - 40);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}

module.exports = { renderPersonalCard, renderServerCard };
