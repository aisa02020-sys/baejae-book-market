// ============================================================
// Supabase 설정
// ------------------------------------------------------------
// 1) supabase.com 에서 프로젝트를 만든 뒤
// 2) Project Settings → API 에서 아래 두 값을 복사해 넣으세요.
//    - Project URL  → supabaseUrl
//    - anon public key → supabaseAnonKey  (service_role 키는 절대 넣지 마세요!)
// 3) 비워 두면 연습 모드로 동작합니다 (이 기기에만 저장, 친구와 공유 안 됨).
// 4) 가입은 닉네임·학과·학년·전화번호 입력만으로 됩니다. 이메일/Auth 설정은 필요 없습니다.
// 자세한 순서는 README.md 를 보세요.
// ============================================================
window.APP_CONFIG = {
  supabaseUrl: "https://kellpjxhmgfroybqfays.supabase.co",      // 예: "https://abcdefgh.supabase.co"
  supabaseAnonKey: "sb_publishable_WKXwmOhMHQQZwMJTR_iNOQ_WolGMUGZ",  // 예: "eyJhbGciOi..."
  // 카카오 책 검색 API (표지 자동 찾기용). developers.kakao.com 앱의 REST API 키.
  // 브라우저에서 쓰는 공개 키라 여기에 넣어도 됩니다.
  kakaoRestApiKey: "9c341a1fe23b219d1608d79909e9d92c",
  // Gemini 키는 여기에 넣지 않습니다. Vercel 환경변수 GEMINI_API_KEY 로만 관리해요 (api/scan.js).
  // 웹푸시 VAPID 공개키 (공개해도 되는 값). 비공개키는 Vercel 환경변수 VAPID_PRIVATE_KEY 에만 있어요 (api/push.js).
  vapidPublicKey: "BNraCk8ZRaaQPWM6AWhFavMTcRdSogrQYMe0iklwuxKtJ7VwqpYmtGYepj17NCzxoPUFwOfsivKe4txq3nG4PYc",
};
