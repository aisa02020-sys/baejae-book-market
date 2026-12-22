// ============================================================
// Supabase 설정
// ------------------------------------------------------------
// 1) supabase.com 에서 프로젝트를 만든 뒤
// 2) Project Settings → API 에서 아래 두 값을 복사해 넣으세요.
//    - Project URL  → supabaseUrl
//    - anon public key → supabaseAnonKey  (service_role 키는 절대 넣지 마세요!)
// 3) 비워 두면 데모 모드(localStorage)로 동작합니다.
//    데모 모드는 내 브라우저에만 저장되므로 친구와 매물이 공유되지 않아요.
// 자세한 순서는 README.md 를 보세요.
// ============================================================
window.APP_CONFIG = {
  supabaseUrl: "",      // 예: "https://abcdefgh.supabase.co"
  supabaseAnonKey: "",  // 예: "eyJhbGciOi..."
};
