# 배재대 전공책 장터 — 실제 공유 사이트

강의명으로 찾고, 안 만나고 거래하는 배재대 전공·교양 중고책 장터입니다.
친구들이 링크로 들어와 실제로 매물을 올리고, 구매 신청·가격 제안·거래 채팅을 할 수 있습니다.

- **구성**: 순수 HTML/CSS/JS (빌드 없음) + Supabase 무료 DB
- **배포**: Netlify 또는 Vercel 무료 호스팅에 폴더만 올리면 끝
- **거래 방식**: 구매 신청 수락 후 거래방에서만 계좌를 안내받아 직접 이체합니다. 플랫폼은 돈을 보관하지 않습니다.
- **디자인**: 시안 5E 서점 편집 디자인 (베이지 종이 톤, 세리프 제목, 표지 중심 그리드). 예시 매물 표지는 `assets/covers/`의 실제 표지 이미지를 씁니다.
- **사용자 구분**: 학교 이메일(@pcu.ac.kr) 인증 후 닉네임·학과·학년 프로필로 거래합니다. 연결 전 연습 모드에서는 인증 배지가 붙지 않습니다.

---

## 먼저 그냥 열어보기 (데모 모드)

`index.html`을 브라우저로 열면 바로 동작합니다.
단, 데모 모드는 내 브라우저(localStorage)에만 저장돼서 **친구와 매물이 공유되지 않습니다.**
친구들과 실제로 쓰려면 아래 1~4단계를 하세요. 전부 무료이고, 카드 등록도 필요 없습니다.

---

## 1단계. Supabase 프로젝트 만들기 (DB)

1. https://supabase.com 접속 → **Start your project** → GitHub 또는 이메일로 가입/로그인
2. **New project** 클릭
   - Name: `baejae-book-market` (아무거나)
   - Database Password: 아무거나 정하고 메모해두기
   - Region: `Northeast Asia (Seoul)` 선택
3. 프로젝트가 만들어질 때까지 1~2분 기다리기

## 2단계. 테이블 만들기 (SQL 실행)

1. 왼쪽 메뉴에서 **SQL Editor** 클릭
2. 이 폴더의 `supabase/schema.sql` 파일을 열어 **전체 복사**
3. SQL Editor에 붙여넣고 **Run** 클릭
4. "Success"가 뜨면 완료. 왼쪽 **Table Editor**에서 profiles, listings, wants, requests, messages, favorites, reviews, reports, notifications 테이블이 보이면 성공입니다.
   (예전 스키마를 이미 실행했어도 같은 파일을 다시 실행하면 없는 컬럼만 추가됩니다.)

## 3단계. 키 복사해서 config.js에 넣기

1. Supabase 왼쪽 아래 **Project Settings**(톱니바퀴) → **API** 클릭
2. 두 값을 복사합니다.
   - **Project URL** (예: `https://abcdefgh.supabase.co`)
   - **anon public** 키 (긴 문자열)
3. 이 폴더의 `config.js`를 열어 빈칸에 붙여넣고 저장합니다.

```js
window.APP_CONFIG = {
  supabaseUrl: "https://abcdefgh.supabase.co",
  supabaseAnonKey: "eyJhbGciOi...(복사한 anon 키)",
};
```

> ⚠️ `service_role` 키는 절대 넣지 마세요. anon 키만 씁니다.
> anon 키는 웹사이트에 공개되는 키라서, 지금 단계에서는 괜찮습니다.
> (대신 누구나 매물을 올릴 수 있는 프로토타입 상태입니다. 아래 "알아둘 것" 참고)

4. `index.html`을 다시 열어 상단에 **"친구들과 매물이 공유되고 있어요"** 라고 뜨면 성공입니다.
   매물을 하나 올려보고, Supabase Table Editor의 listings에 행이 생기는지 확인하세요.

## 3-1단계. 학교 이메일 인증 켜기 (Auth)

키만 넣으면 매물은 공유되지만, **실제 인증 메일**은 이 설정을 해야 갑니다.

1. Supabase 왼쪽 메뉴 **Authentication → Providers → Email** 켜기 (Enable Email provider)
2. **Authentication → Email Templates → Magic Link** 템플릿 본문에 인증번호가 보이게 `{{ .Token }}` 을 넣기
   - 예: `배재북장 인증번호는 {{ .Token }} 입니다.`
   - 이게 없으면 링크만 가고 6자리 코드가 안 보입니다.
3. **Authentication → URL Configuration**에 배포 주소(예: `https://baejae-book-market.vercel.app`)를 Site URL로 넣기
4. 사이트에서 @pcu.ac.kr 이메일로 가입해보고, 메일로 온 6자리 코드가 통과하는지 확인
   - 인증이 완료된 사람에게만 "✓ 학교 인증" 배지가 붙습니다.

## 3-2단계. 거래 이메일 알림 (선택)

사이트 안 알림(상단 알림 버튼)은 바로 동작합니다. 이메일로도 보내려면:

1. https://resend.com 가입 → API 키 발급 (무료 한도 있음)
2. Supabase CLI로 함수 배포:
   ```bash
   supabase functions deploy notify
   supabase secrets set RESEND_API_KEY=re_xxx NOTIFY_FROM="배재북장 <noreply@your-domain>"
   ```
3. `supabase/functions/notify/index.ts`가 notifications 테이블의 미발송 알림을 읽어 발송합니다.
   주기 실행은 Supabase **Cron**(Database → Cron)에서 이 함수를 몇 분마다 호출하게 걸어두세요.
4. 키를 안 넣으면 발송만 생략되고 사이트 내 알림은 그대로 동작합니다.

## 4단계. 웹사이트로 배포하기 (링크 만들기)

둘 중 하나만 하면 됩니다. **Netlify가 제일 쉽습니다.**

### 방법 A. Netlify (추천, 드래그 앤 드롭)

1. https://app.netlify.com 접속 → 가입/로그인 (GitHub 계정 추천)
2. **Add new site → Deploy manually** 클릭
3. 이 폴더(`baejae-book-market-site`)를 통째로 화면에 **드래그 앤 드롭**
4. 잠시 뒤 `https://랜덤이름.netlify.app` 주소가 생깁니다. 이게 친구들한테 보낼 링크입니다.
5. (선택) Site settings → Change site name에서 주소를 `baejae-books`처럼 바꿀 수 있습니다.

코드를 수정한 뒤에는 같은 화면에 폴더를 다시 드래그하면 업데이트됩니다.

### 방법 B. Vercel

1. https://vercel.com 접속 → 가입/로그인
2. 이 폴더를 GitHub 저장소에 올린 뒤 **Add New → Project**에서 저장소 선택 → Deploy
   (또는 Vercel CLI: 폴더에서 `npx vercel` 실행)
3. `https://프로젝트이름.vercel.app` 주소가 생깁니다.

---

## 친구들한테 보내기

배포 링크를 단톡방에 보내면 됩니다. 각자 닉네임을 정하고(오른쪽 위 버튼),
책 팔기 탭에서 매물을 올리면 모두에게 바로 보입니다.
구매 신청이 오면 거래함에서 수락하고, 거래방 채팅으로 연락하면 됩니다.

거래 흐름:

1. 구매 신청 / 가격 제안
2. 판매자 수락 → 거래방이 열림
3. 판매자가 거래방에서만 계좌 안내 → 구매자가 직접 이체 (플랫폼은 돈을 보관하지 않음)
4. 판매자가 이체를 확인하고 지정 장소(학생회관 로비, 도서관 입구 등)에 책을 놔두고 사진 인증
5. 구매자가 가져간 뒤 수령 완료 → 후기
6. 책이 없거나 못 찾으면 **문제 알리고 거래 중단** + 거래 채팅으로 협의 (필요하면 판매자가 직접 환불)

---

## 파일 구성

| 파일 | 설명 |
|---|---|
| `index.html` | 화면 구조 |
| `styles.css` | 디자인 (시안 5E 서점 편집 디자인, 모바일 우선) |
| `assets/covers/` | 예시 매물의 실제 책 표지 이미지 (로딩 실패 시 CSS 표지 폴백) |
| `app.js` | 전체 기능 (검색, 등록, 거래, 채팅, 찜, 구해요) |
| `config.js` | Supabase URL/anon 키 넣는 곳 |
| `supabase/schema.sql` | DB 테이블(profiles/listings/wants/requests/messages/favorites/reviews/reports/notifications) + RLS 정책 |
| `supabase/functions/notify/index.ts` | 거래 이메일 알림 Edge Function (Resend) |
| `netlify.toml`, `vercel.json` | 배포 설정 (그대로 두면 됨) |

## 알아둘 것 (중요)

- **돈은 직접 이체로 오갑니다.** 플랫폼은 돈을 보관하지 않으므로 강제 환불이 불가능합니다.
  계좌는 수락된 거래방에서만 안내하고, 이체 전 학교 인증·후기를 확인하세요.
  PG 안전결제를 붙이려면 사업자등록, 통신판매업 신고, PG사(토스페이먼츠 등) 계약이 필요합니다 (향후 단계).
- **연습 모드에서는 로그인이 없습니다.** 브라우저 저장값으로만 사람을 구분하고
  인증 배지도 붙지 않습니다. 위 3-1단계까지 하면 학교 이메일 인증이 실제로 동작합니다.
  다만 RLS 정책은 아직 프로토타입용(anon 읽기/쓰기 허용)이라, 공개 서비스로 키울 때는
  `schema.sql`의 정책을 auth.uid() 기준 "본인 것만 수정 가능"으로 조여야 합니다.
- **무료 플랜 한도**: Supabase 무료는 DB 500MB, 프로젝트가 1주일 정도
  아무도 안 쓰면 일시정지될 수 있습니다(대시보드에서 다시 켜면 됩니다).
  Netlify/Vercel 무료로 이 정도 트래픽은 충분합니다.
- 사진은 브라우저에서 자동 압축(긴 변 1200px)해 DB에 저장됩니다. 실서비스에서는
  Supabase Storage로 옮기는 게 좋습니다.
- 거래 기한: 수락 24시간, 이체 12시간, 수령 48시간. 이체 전 단계는 기한이 지나면
  자동으로 취소되고 매물이 다시 판매중으로 돌아갑니다.

## 다음 단계 아이디어

1. RLS 정책을 본인 행만 수정 가능하게 조이기
2. 웹 푸시 / 카카오 알림톡
3. 학교에 무인 보관함 설치 제안 (거래 데이터가 쌓인 뒤)
4. 앱으로 감싸서 출시 (PWA → 앱스토어)
