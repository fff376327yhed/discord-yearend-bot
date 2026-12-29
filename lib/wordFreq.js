const { STOPWORDS } = require('../config');

/**
 * 정확도 개선 시도 기록 (나중에 다시 손볼 사람을 위해 남겨둠):
 *
 * mecab-ko 계열 진짜 형태소 분석기를 붙여보려고 두 가지를 실제로 설치해서 테스트함:
 *   - @mecab-ko/node : README는 Windows/macOS/Linux 전부 지원한다고 적혀있지만,
 *     실제로는 플랫폼별 바이너리 패키지(@mecab-ko/node-win32-x64-msvc 등)가
 *     npm 레지스트리에 발행 자체가 안 되어있어서(404) 설치 직후 require 가 터짐.
 *   - khaiii (WASM 포트) : 패키지 자체는 설치되지만, 번들된 빌드가 오래돼서
 *     (Emscripten 구버전) Node 18+ 의 내장 fetch 때문에 "Failed to parse URL
 *     from .../libkhaiii.wasm" 에러로 아예 실행이 안 됨.
 *
 * 즉 둘 다 "설치는 되는데 막상 안 돌아가는" 상태라, 외부 네이티브/WASM 의존성 없이
 * 어디서나(윈도우 포함) 확실하게 동작하는 아래의 "조사/어미 제거" 방식으로 대체함.
 * 이건 진짜 형태소 분석이 아니라 "자주 쓰이는 조사·어미를 단어 끝에서 잘라내는"
 * 규칙 기반 방식이라 100% 정확하진 않지만, 공백만으로 자르는 것보다는 꽤 나아짐
 * ("날씨가"/"날씨는"/"날씨도" 가 전부 "날씨"로 합쳐짐). 나중에 괜찮은 네이티브
 * 분석기가 나오면 stripSuffix() 자리만 교체하면 됨.
 */

const URL_RE = /https?:\/\/\S+/g;
const MENTION_RE = /<@!?\d+>|<#\d+>|<@&\d+>/g;
const CUSTOM_EMOJI_RE = /<a?:\w+:\d+>/g;
const PUNCT_RE = /[^\p{L}\p{N}\s]/gu; // 유니코드 문자/숫자/공백 제외 전부 제거

// 자주 쓰이는 조사 + 종결/연결 어미. 길이가 긴 것부터 매칭해야
// "에서"를 "에"보다 먼저 잘라내는 식으로 올바르게 처리됨 (아래서 자동 정렬함).
const SUFFIXES = [
  '에게서', '으로써', '으로서', '에서는', '에서도', '이라도', '라도', '이지만', '지만',
  '에서', '에게', '한테', '으로', '까지', '부터', '마저', '조차', '이나', '보다',
  '습니다', 'ㅂ니다', '했어요', '했어요', '하네요', '하죠', '하는데',
  '거든요', '잖아요', '인데요', '인가요', '이에요', '예요',
  '어요', '아요', '여요', '해요', '네요', '구나',
  '은', '는', '이', '가', '을', '를', '의', '에', '도', '만', '나', '와', '과', '로',
  '네', '죠', '요', '다',
].sort((a, b) => b.length - a.length);

function stripSuffix(token) {
  for (const suf of SUFFIXES) {
    if (token.length > suf.length && token.endsWith(suf)) {
      return token.slice(0, token.length - suf.length);
    }
  }
  return token;
}

function tokenize(content) {
  if (!content) return [];
  let text = content
    .replace(URL_RE, ' ')
    .replace(MENTION_RE, ' ')
    .replace(CUSTOM_EMOJI_RE, ' ')
    .replace(PUNCT_RE, ' ');

  return text
    .split(/\s+/)
    .map((t) => t.trim())
    .map((t) => stripSuffix(t))
    .filter((t) => t.length >= 2) // 한 글자 토큰은 노이즈가 많아 제외
    .filter((t) => !STOPWORDS.includes(t));
}

/** @returns {Record<string, number>} 단어 -> 등장 횟수 */
function buildWordFreq(messagesContent) {
  const freq = {};
  for (const content of messagesContent) {
    for (const token of tokenize(content)) {
      freq[token] = (freq[token] || 0) + 1;
    }
  }
  return freq;
}

/** 여러 날짜의 wordFreq(Record<string, number>) 를 하나로 합산 */
function mergeWordFreq(freqList) {
  const merged = {};
  for (const freq of freqList) {
    for (const [word, count] of Object.entries(freq)) {
      merged[word] = (merged[word] || 0) + count;
    }
  }
  return merged;
}

function topN(freq, n) {
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

module.exports = { tokenize, buildWordFreq, mergeWordFreq, topN };
