// 첨부파일의 contentType(MIME) 기준으로 이미지/GIF/영상/기타를 집계
function categorizeAttachments(attachmentTypes) {
  const counts = { image: 0, gif: 0, video: 0, other: 0 };
  for (const type of attachmentTypes || []) {
    if (!type) { counts.other += 1; continue; }
    if (type === 'image/gif') counts.gif += 1;
    else if (type.startsWith('image/')) counts.image += 1;
    else if (type.startsWith('video/')) counts.video += 1;
    else counts.other += 1;
  }
  return counts;
}

// 파일 첨부가 아니라 "짤방 링크"로 GIF를 보내는 경우(텐서/기피 등)도 집계에 포함
const GIF_LINK_RE = /(tenor\.com|giphy\.com|\.gif(?:[?#]|$))/i;
function hasGifLink(content) {
  if (!content) return false;
  return GIF_LINK_RE.test(content);
}

module.exports = { categorizeAttachments, hasGifLink };
