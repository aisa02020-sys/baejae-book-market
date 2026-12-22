# 배재대 전공책 장터 — 실제 공유 사이트

강의명으로 찾고, 안 만나고 거래하는 배재대 전공·교양 중고책 장터입니다.
친구들이 링크로 들어와 실제로 매물을 올리고, 구매 신청·가격 제안·거래 채팅을 할 수 있습니다.

- **구성**: 순수 HTML/CSS/JS (빌드 없음) + Supabase 무료 DB
- **배포**: Netlify 또는 Vercel 무료 호스팅에 폴더만 올리면 끝
- **결제**: 실제 결제는 연동되지 않았고, 안전결제 흐름만 모의로 표시됩니다.
- **사용자 구분**: 닉네임 기반 간이 방식입니다. 학교 이메일 인증도 모의 표시입니다.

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
4. "Success"가 뜨면 완료. 왼쪽 **Table Editor**에서 listings, wants, requests, messages 테이블이 보이면 성공입니다.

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

4. `index.html`을 다시 열어 상단에 **"실시간 공유 모드 (Supabase 연결됨)"** 라고 뜨면 성공입니다.
   매물을 하나 올려보고, Supabase Table Editor의 listings에 행이 생기는지 확인하세요.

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
2. 판매자 수락
3. 구매자 안전결제 (모의 — 실제 돈은 오가지 않음)
4. 판매자가 지정 장소(학생회관 로비, 도서관 입구 등)에 책을 놔두고 사진 인증
5. 구매자가 가져간 뒤 수령 완료 → 정산 (모의)
6. 책이 없거나 못 찾으면 **문제 알리고 정산 보류** + 거래 채팅으로 연락

---

## 파일 구성

| 파일 | 설명 |
|---|---|
| `index.html` | 화면 구조 |
| `styles.css` | 디자인 (모바일 우선, 당근/번개장터식) |
| `app.js` | 전체 기능 (검색, 등록, 거래, 채팅, 찜, 구해요) |
| `config.js` | Supabase URL/anon 키 넣는 곳 |
| `supabase/schema.sql` | DB 테이블 + RLS 정책 |
| `netlify.toml`, `vercel.json` | 배포 설정 (그대로 두면 됨) |

## 알아둘 것 (중요)

- **실제 돈은 오가지 않습니다.** 안전결제는 화면 흐름만 있는 모의입니다.
  진짜 결제를 붙이려면 사업자등록, 통신판매업 신고, PG사(토스페이먼츠 등) 계약이 필요합니다.
- **로그인이 없습니다.** 닉네임과 브라우저 저장값으로만 사람을 구분합니다.
  브라우저를 바꾸면 다른 사람이 되고, 남의 거래를 건드리는 것도 기술적으로는 가능합니다.
  친구들끼리 테스트하는 단계까지만 쓰고, 공개 서비스로 키울 때는
  Supabase Auth(학교 이메일 로그인)를 붙이고 `schema.sql`의 RLS 정책을
  "본인 것만 수정 가능"으로 조여야 합니다.
- **무료 플랜 한도**: Supabase 무료는 DB 500MB, 프로젝트가 1주일 정도
  아무도 안 쓰면 일시정지될 수 있습니다(대시보드에서 다시 켜면 됩니다).
  Netlify/Vercel 무료로 이 정도 트래픽은 충분합니다.
- 사진 인증 이미지는 작은 파일만 DB에 저장됩니다. 실서비스에서는
  Supabase Storage로 옮기는 게 좋습니다.

## 다음 단계 아이디어

1. Supabase Auth로 학교 이메일(@pcu.ac.kr) 실제 인증
2. 거래 알림 (웹 푸시 또는 카카오 알림톡)
3. 학교에 무인 보관함 설치 제안 (거래 데이터가 쌓인 뒤)
4. 앱으로 감싸서 출시 (PWA → 앱스토어)
