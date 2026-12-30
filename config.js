// 공통 설정값. 여기 숫자/문구만 바꾸면 대부분의 "정책" 조정이 가능하도록 모아둠.
module.exports = {
  // 집계 cron 스케줄 (node-cron 형식). 기본: 매일 새벽 4시에 전날치 raw 로그 -> dailyAggregate 로 말아올림
  DAILY_ROLLUP_CRON: '0 4 * * *',

  // 보이스 채널 세션이 비정상 종료(봇 재시작 등)로 닫히지 않았을 때 강제로 끊어주는 최대 세션 길이(분)
  MAX_VOICE_SESSION_MINUTES: 60 * 12,

  // raw 로그(메시지 원문 등)는 집계(dailyAggregate)로 변환된 뒤에도 이 일수만큼은 더 보관함
  // (나중에 통계 로직을 바꿔서 재집계해야 할 때를 대비). 이 기간이 지난 raw 로그는 매일 cron이 자동 삭제.
  // 채팅이 매우 많은 서버라면 이 값을 줄여서(예: 3~7) 저장공간/비용을 아낄 수 있음.
  RAW_LOG_RETENTION_DAYS: 14,

  // Firestore 배치 삭제 시 한 번에 처리할 문서 개수 (Firestore 배치 쓰기 한도는 500)
  FIRESTORE_DELETE_BATCH_SIZE: 400,

  // 연말정산 리포트에서 "활발한 시간대" 구간을 나누는 단위(시간)
  HOUR_BUCKET_SIZE: 3,

  // 단어 빈도 분석 시 제외할 조사/의존명사/흔한 불용어 (완전하지 않음 - lib/wordFreq.js 설명 참고)
  STOPWORDS: [
    '이', '가', '은', '는', '을', '를', '에', '의', '도', '로', '으로',
    '와', '과', '한', '하다', '있다', '없다', '그리고', '근데', 'ㅋㅋ', 'ㅋㅋㅋ',
    '음', '아', '그', '저', '것', '좀', '진짜', '그냥', '이제', '너무',
  ],

  // 리포트에 표시할 Top N 개수
  TOP_N: 5,

  // "칭호(타이틀)" 판정 기준 — 다른 연말정산/wrapped류 봇들의 "award" 기능을 참고해서 추가
  NIGHT_HOURS: [0, 1, 2, 3, 4, 5], // 이 시간대 메시지 비율이 높으면 "올빼미"
  TITLE_THRESHOLDS: {
    nightOwlRatio: 0.3,     // 전체 메시지 중 새벽 시간대 비율
    streakDays: 14,         // 연속 출석일
    mediaRatio: 0.3,        // 전체 메시지 중 사진/GIF/영상 비율
    reactionGivenRatio: 1.5, // (리액션 준 횟수) / (내가 보낸 메시지 수)
    popularMessageReactions: 10, // 메시지 하나가 받은 리액션 수
  },

  // 자동 월간/연간 리포트 cron 스케줄
  AUTO_MONTHLY_REPORT_CRON: '0 9 1 * *', // 매월 1일 09:00 — 지난달 리포트
  AUTO_YEARLY_REPORT_CRON: '10 9 1 1 *',  // 1월 1일 09:10 — 작년 리포트

  // Firestore 무료(Spark) 플랜 하루 할당량(쓰기/읽기/삭제 각 2만/5만/2만 건)에 도달하기 "전에"
  // 미리 멈추기 위한 안전 마진. lib/quotaGuard.js 가 이 숫자를 기준으로 추적함.
  // (주의: 이 카운터는 봇 프로세스 메모리에만 있어서 재시작하면 0으로 리셋됨 — 완벽한 보장은
  // 아니고 "같은 프로세스가 켜져있는 동안 한 번에 너무 많이 쓰는 것"을 막는 느슨한 안전장치임)
  FIRESTORE_DAILY_SAFETY_LIMITS: {
    writes: 18000,
    reads: 45000,
    deletes: 18000,
  },
};
