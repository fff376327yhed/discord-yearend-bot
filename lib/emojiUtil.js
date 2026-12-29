// 디스코드 커스텀 이모지: <:name:id> 또는 <a:name:id> (애니메이션)
const CUSTOM_EMOJI_RE = /<a?:\w+:\d+>/g;

// 흔히 쓰이는 유니코드 이모지 범위 (완벽한 전체 유니코드 Emoji 스펙은 아니지만 실사용엔 충분)
const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}]/gu;

function extractEmojis(content) {
  if (!content) return { customEmojis: [], unicodeEmojis: [] };
  const customEmojis = content.match(CUSTOM_EMOJI_RE) || [];
  const unicodeEmojis = content.match(UNICODE_EMOJI_RE) || [];
  return { customEmojis, unicodeEmojis };
}

module.exports = { extractEmojis };
