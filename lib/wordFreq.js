const { STOPWORDS } = require('../config');

/**
 * 주의: 이건 "형태소 분석"이 아니라 공백 기준의 단순 토큰화입니다.
 * 한국어는 조사가 단어 뒤에 바로 붙기 때문에("안녕하세요", "안녕하세요는" 이 다른 토큰으로 잡힘)
 * 완벽한 정확도는 안 나옵니다. 더 정확하게 하려면:
 *   - Node 쪽: mecab-ko 를 감싼 패키지(예: eunjeon) 설치해서 형태소 단위로 교체
 *   - 또는 집계 cron 을 Python 워커로 분리해서 kiwipiepy 로 분석 후 결과만 받아오기
 * 지금은 빠르게 돌아가는 버전으로 두고, 필요해지면 이 파일의 tokenize() 함수만 교체하면 됩니다.
 */

const URL_RE = /https?:\/\/\S+/g;
const MENTION_RE = /<@!?\d+>|<#\d+>|<@&\d+>/g;
const CUSTOM_EMOJI_RE = /<a?:\w+:\d+>/g;
const PUNCT_RE = /[^\p{L}\p{N}\s]/gu; // 유니코드 문자/숫자/공백 제외 전부 제거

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
