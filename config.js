// ============================================================
// Supabase 설정
// ------------------------------------------------------------
// 1) supabase.com 에서 프로젝트를 만든 뒤
// 2) Project Settings → API 에서 아래 두 값을 복사해 넣으세요.
//    - Project URL  → supabaseUrl
//    - anon public key → supabaseAnonKey  (service_role 키는 절대 넣지 마세요!)
// 3) 비워 두면 연습 모드로 동작합니다 (이 기기에만 저장, 친구와 공유 안 됨).
// 4) 실제 학교 이메일 인증은 Supabase Authentication → Email 설정이 추가로 필요합니다.
//    (README 3-1단계 참고)
// 자세한 순서는 README.md 를 보세요.
// ============================================================
window.APP_CONFIG = {
  supabaseUrl: "https://kellpjxhmgfroybqfays.supabase.co",      // 예: "https://abcdefgh.supabase.co"
  supabaseAnonKey: "sb_publishable_WKXwmOhMHQQZwMJTR_iNOQ_WolGMUGZ",  // 예: "eyJhbGciOi..."
};
