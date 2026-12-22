"use strict";
/* 배재북장 — 배재대 전공책 장터
   정적 사이트 + Supabase (미설정 시 localStorage 데모 모드)
   기획: docs/PLAN.md / 디자인: docs/DESIGN.md */

const CONDITIONS = ["깨끗함", "필기 있음", "한두 페이지 필기", "밑줄 있음", "형광펜 있음", "페이지 찍힘", "물자국/자국 있음", "표지 사용감", "부록 있음", "부록 없음"];
const PLACES = ["학생회관 1층 로비", "도서관 입구", "정문 경비실 앞", "기숙사 로비", "협의"];
/* 거래 상태 키는 supabase/schema.sql 과 호환을 위해 그대로 두고, 표시 문구만 직접 이체 기준으로 쓴다.
   paid = 구매자가 이체를 마치고 판매자 확인을 기다리는 단계 (플랫폼이 돈을 보관하지 않음) */
const STATUS_LABEL = {
  requested: "구매 신청", accepted: "수락됨 · 계좌 안내/이체 대기", paid: "이체 완료 · 판매자 확인 대기",
  dropped: "놔두기 완료 · 수령 대기", completed: "거래 완료",
  disputed: "문제 신고 · 거래 중단", cancelled: "취소됨", refunded: "거래 중단 · 직접 환불",
};
/* 예시 매물의 실제 책 표지 이미지 (시안 5E에서 가져온 표지 파일). 로딩 실패 시 CSS 표지로 폴백한다. */
const SEED_COVERS = {
  "식품유통론": "https://image.aladin.co.kr/product/7831/85/letslook/K122434528_f.jpg",
  "조리원리": "https://www.gyomoon.com/book/book_image/b8220_2.jpg",
  "생애주기영양학": "https://image.aladin.co.kr/product/26414/73/letslook/8936321617_f.jpg",
  "식품화학": "https://image.aladin.co.kr/product/23483/24/letslook/8971407301_b.jpg",
  "마케팅원론": "https://bookimg.bookcube.com/480/2602/260207887.jpg",
  "식생활관리": "https://shopping-phinf.pstatic.net/main_3444108/34441081630.20220907093943.jpg",
  "서양조리실습": "https://contents.kyobobook.co.kr/sih/pdt/fit-in/458x687/9788933609859.jpg",
  "대학 글쓰기": "https://www.bookprice.co.kr/img_thumb/9788971805718.jpg",
};
const QUICK_COURSES = ["식품유통론", "식품화학", "생애주기영양학", "조리원리", "대학영어", "심리학개론"];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => Number(n || 0).toLocaleString("ko-KR") + "원";
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
const nowIso = () => new Date().toISOString();
const fieldOf = (form, name) => form.elements.namedItem(name);

/* ---------- 사용자 프로필 (온보딩에서 입력, localStorage 저장) ----------
   Supabase 연결 시에는 온보딩의 이메일 인증 단계만 실제 인증(Supabase Auth)으로
   교체하면 되고, 프로필 필드(nickname/dept/gradeYear/interests)는 그대로 쓴다. */
const ACTOR_DEFAULTS = {
  nickname: "", verified: false, email: "",
  dept: "", gradeYear: "", interests: [],
  onboarded: false, guest: false,
};
function loadActor() {
  try {
    const saved = JSON.parse(localStorage.getItem("bbm_actor") || "null");
    if (saved && saved.id) return { ...ACTOR_DEFAULTS, ...saved, interests: Array.isArray(saved.interests) ? saved.interests : [] };
  } catch (_) {}
  const actor = { id: uid(), ...ACTOR_DEFAULTS, nickname: "배재학생" + Math.floor(100 + Math.random() * 900) };
  localStorage.setItem("bbm_actor", JSON.stringify(actor));
  return actor;
}
let actor = loadActor();
function saveActor() { localStorage.setItem("bbm_actor", JSON.stringify(actor)); }
/* 거래 상대에게 보이는 한 줄: "식품영양학과 3학년" (이메일·실명은 안 보임) */
function profileMeta(a = actor) {
  return [a.dept, a.gradeYear].filter(Boolean).join(" ");
}
function sellerMetaOf(l) {
  if (l.seller_id === actor.id) return profileMeta();
  return [l.seller_dept, l.seller_grade].filter(Boolean).join(" ");
}

/* ---------- 데이터 계층 ---------- */
const cfg = window.APP_CONFIG || {};
const useSupabase = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
const sb = useSupabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;

let listings = [], wants = [], requests = [], messages = [];
let favorites = new Set(JSON.parse(localStorage.getItem("bbm_favs") || "[]"));
let category = "all", sortBy = "latest", query = "", currentTab = "market", tradeFilter = "all";
let openRequestId = null;
const sellChoice = { category: "전공", grade: "상", place: PLACES[0] };

function seedDemo() {
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const mk = (course, title, edition, grade, cond, price, listPrice, cat, seller, rating, h, dept, gradeYear) => ({
    id: uid(), category: cat, course, title, edition, grade, conditions: cond,
    description: "", price, list_price: listPrice, place: PLACES[0],
    seller_id: "demo-" + seller, seller_nickname: seller, seller_verified: true, seller_rating: rating,
    seller_dept: dept || "", seller_grade: gradeYear || "",
    status: "available", created_at: hoursAgo(h),
  });
  return {
    listings: [
      mk("식품유통론", "식품유통론", "3판", "상", ["한두 페이지 필기", "깨끗함"], 12000, 28000, "전공", "조리과선배", 4.8, 2, "외식조리학과", "4학년"),
      mk("식품화학", "식품화학", "2판", "중", ["밑줄 있음", "페이지 찍힘"], 15000, 34000, "전공", "영양학과3학년", 4.6, 5, "식품영양학과", "3학년"),
      mk("생애주기영양학", "생애주기영양학", "2024년판", "최상", ["깨끗함", "부록 있음"], 18000, 32000, "전공", "복수전공러", 5.0, 9, "식품영양학과", "3학년"),
      mk("식생활관리", "식생활관리", "개정판", "상", ["형광펜 있음"], 10000, 24000, "전공", "배재맛집러", 4.7, 26, "외식조리학과", "2학년"),
      mk("조리원리", "조리원리", "4판", "중", ["필기 있음", "표지 사용감"], 9000, 26000, "전공", "칼잡이", 4.5, 30, "외식조리학과", "3학년"),
      mk("대학영어", "대학영어 리딩", "2025년판", "최상", ["깨끗함"], 8000, 21000, "교양", "교양수집가", 4.9, 50, "경영학과", "4학년"),
      mk("심리학개론", "심리학의 이해", "5판", "상", ["한두 페이지 필기"], 11000, 25000, "교양", "마음읽기", 4.8, 74, "심리상담학과", "3학년"),
      mk("컴퓨터활용", "컴퓨터활용능력 1급 필기", "2026년판", "하", ["필기 있음", "물자국/자국 있음", "페이지 찍힘"], 6000, 30000, "교양", "자격증사냥꾼", 4.3, 100, "컴퓨터공학과", "2학년"),
    ],
    wants: [
      { id: uid(), course: "식품미생물학", title: "식품미생물학", max_price: 15000, note: "깨끗한 거면 바로 살게요", buyer_id: "demo-w1", buyer_nickname: "새내기", created_at: hoursAgo(3) },
      { id: uid(), course: "영양교육", title: "영양교육 및 상담", max_price: 12000, note: "판수 상관없어요", buyer_id: "demo-w2", buyer_nickname: "영양이", created_at: hoursAgo(28) },
    ],
    requests: [], messages: [],
  };
}
function loadDemo() {
  try {
    const saved = JSON.parse(localStorage.getItem("bbm_demo_v1") || "null");
    if (saved && Array.isArray(saved.listings)) return saved;
  } catch (_) {}
  const seeded = seedDemo();
  localStorage.setItem("bbm_demo_v1", JSON.stringify(seeded));
  return seeded;
}
function saveDemo() {
  if (!useSupabase) localStorage.setItem("bbm_demo_v1", JSON.stringify({ listings, wants, requests, messages }));
}

async function loadAll() {
  if (useSupabase) {
    const [l, w, r] = await Promise.all([
      sb.from("listings").select("*").order("created_at", { ascending: false }),
      sb.from("wants").select("*").order("created_at", { ascending: false }),
      sb.from("requests").select("*").or(`buyer_id.eq.${actor.id},seller_id.eq.${actor.id}`).order("created_at", { ascending: false }),
    ]);
    if (l.error) throw l.error;
    listings = l.data || []; wants = w.data || []; requests = r.data || [];
    if (requests.length) {
      const m = await sb.from("messages").select("*").in("request_id", requests.map((x) => x.id)).order("created_at", { ascending: true });
      messages = m.data || [];
    } else messages = [];
  } else {
    const demo = loadDemo();
    listings = demo.listings; wants = demo.wants; requests = demo.requests; messages = demo.messages;
  }
}

async function dbInsert(table, row) {
  if (useSupabase) {
    const { data, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    return data;
  }
  const local = { ...row, id: row.id || uid(), created_at: row.created_at || nowIso() };
  ({ listings, wants, requests, messages })[table].unshift(local);
  if (table === "messages") messages.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  saveDemo();
  return local;
}
async function dbUpdate(table, id, patch) {
  if (useSupabase) {
    const { data, error } = await sb.from(table).update(patch).eq("id", id).select().single();
    if (error) throw error;
    return data;
  }
  const arr = ({ listings, wants, requests, messages })[table];
  const idx = arr.findIndex((x) => x.id === id);
  if (idx >= 0) arr[idx] = { ...arr[idx], ...patch };
  saveDemo();
  return arr[idx];
}
async function refresh(silent) {
  try { await loadAll(); renderAll(); if (!silent) toast("새로고침했어요"); }
  catch (e) { console.error(e); toast("불러오기에 실패했어요. Supabase 설정을 확인해주세요"); }
}

/* ---------- 공통 UI ---------- */
let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg; el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}
function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) { btn.dataset.label = btn.textContent; btn.textContent = label || "처리 중…"; btn.disabled = true; }
  else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
}
function coverTone(seed) {
  let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 8;
}
/* 사용자가 올린 사진(photo_url)이 있으면 그 사진 우선, 없으면 예시 표지, 둘 다 없으면 CSS 표지 */
function coverUrl(l) {
  return l.photo_url || l.cover_url || SEED_COVERS[l.course] || SEED_COVERS[l.title] || "";
}
function coverHTML(l, sheet) {
  const img = coverUrl(l);
  return `<div class="cover cover-tone-${coverTone(l.title + l.course)}" aria-hidden="true">
      ${img ? `<img class="cover-img" src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}
      <span class="cover-pub">${esc(l.course || "")}</span>
      <span class="cover-title">${esc(l.title || "")}</span>
      ${sheet ? "" : `<span class="cover-sub">${esc(l.edition || "")} · 상태 ${esc(l.grade || "-")}</span>`}
      <span class="cover-foot"><span>배재북장</span><span class="cover-seal">중고</span></span>
    </div>`;
}
function gradeBadge(l) {
  const cls = l.grade === "최상" || l.grade === "상" ? "g-a" : l.grade === "하" ? "g-c" : "";
  return `<span class="grade-badge ${cls}">${esc(l.grade || "-")} 등급</span>`;
}
function discountPct(l) {
  if (!l.list_price || l.list_price <= l.price) return 0;
  return Math.round((1 - l.price / l.list_price) * 100);
}
function timeLabel(iso) {
  const d = new Date(iso); if (isNaN(d)) return "";
  const diff = Date.now() - d.getTime();
  if (diff < 60e3) return "방금 전";
  if (diff < 3600e3) return Math.floor(diff / 60e3) + "분 전";
  if (diff < 86400e3) return Math.floor(diff / 3600e3) + "시간 전";
  if (diff < 7 * 86400e3) return Math.floor(diff / 86400e3) + "일 전";
  return d.toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}
function conditionTags(l) {
  return (l.conditions || []).map((c) => {
    const cls = c === "깨끗함" || c === "부록 있음" ? "tag good" : (c.includes("자국") || c.includes("찍힘") ? "tag warn" : "tag");
    return `<span class="${cls}">${esc(c)}</span>`;
  }).join("");
}
function listingCard(l) {
  const pct = discountPct(l);
  const fav = favorites.has(l.id);
  const sold = l.status !== "available";
  return `<article class="listing-card ${sold ? "sold-dim" : ""}" data-open-listing="${l.id}" role="button" tabindex="0" aria-label="${esc(l.course)} ${esc(l.title)} ${won(l.price)}">
    <div class="cover-wrap">
      ${coverHTML(l, false)}
      ${sold ? `<span class="sold-badge">${l.status === "sold" ? "판매완료" : "예약중"}</span>` : pct ? `<span class="off-badge">${pct}% 할인</span>` : ""}
      <button class="fav-btn ${fav ? "on" : ""}" data-fav="${l.id}" type="button" aria-label="${fav ? "찜 해제" : "찜하기"}">${fav ? "♥" : "♡"}</button>
    </div>
    <div class="listing-info">
      <div class="course-label">${esc(l.course)} · ${esc(l.category)}</div>
      <div class="listing-title">${esc(l.title)}</div>
      <div class="meta-line">${esc(l.edition || "")} · ${timeLabel(l.created_at)} 등록</div>
      <div class="price-row">
        <span class="price">${won(l.price)}</span>
        ${l.list_price ? `<span class="list-price">${won(l.list_price)}</span>` : ""}
        ${pct ? `<span class="discount">${pct}%</span>` : ""}
      </div>
      <div class="tag-row">${gradeBadge(l)}${conditionTags(l)}</div>
      <div class="seller-line">${l.seller_verified ? '<span class="verified">✓ 학교 인증</span>' : ""}<span>${esc(l.seller_nickname || "")}${sellerMetaOf(l) ? " · " + esc(sellerMetaOf(l)) : ""}${l.seller_rating ? " · ★ " + Number(l.seller_rating).toFixed(1) : ""}</span></div>
    </div>
  </article>`;
}

/* ---------- 목록 렌더 ---------- */
function visibleListings() {
  let arr = listings.filter((l) => category === "all" || l.category === category);
  if (query) {
    const q = query.toLowerCase().replace(/\s+/g, "");
    arr = arr.filter((l) => (l.course + l.title).toLowerCase().replace(/\s+/g, "").includes(q));
  }
  const by = {
    latest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    priceAsc: (a, b) => a.price - b.price,
    priceDesc: (a, b) => b.price - a.price,
    discount: (a, b) => discountPct(b) - discountPct(a),
  };
  return [...arr].sort(by[sortBy] || by.latest);
}
function renderMarket() {
  const arr = visibleListings();
  $("#listingList").innerHTML = arr.map(listingCard).join("");
  const empty = $("#emptyMarket");
  empty.classList.toggle("hidden", arr.length > 0);
  if (!arr.length && query) {
    empty.innerHTML = `<p class="empty-title">'${esc(query)}' 매물이 없어요</p>
      <p>구해요에 올려두면 가진 사람이 보고 팔 수 있어요.</p>
      <button class="primary-btn" data-want-from-search type="button">구해요 올리기</button>`;
  } else if (!arr.length) {
    empty.innerHTML = `<p class="empty-title">아직 매물이 없어요</p>
      <p>종강한 책부터 첫 매물로 올려보세요. 같은 강의를 듣는 후배가 바로 찾을 수 있어요.</p>
      <button class="primary-btn" data-go-sell type="button">책 팔기</button>`;
  }
  $("#resultCount").textContent = query
    ? `'${query}' 검색 결과 ${arr.length}권`
    : `${category === "all" ? "전체" : category} 매물 ${arr.length}권`;
  $("#hero").classList.toggle("hidden", Boolean(query));
}
function renderWants() {
  $("#wantList").innerHTML = wants.map((w) => `<article class="want-card">
    <span class="status-pill wait">구해요</span>
    <h3>${esc(w.title)}</h3>
    <p class="meta-line">${esc(w.course)} / 희망가 ${w.max_price ? won(w.max_price) + " 이하" : "협의"}</p>
    <p class="meta-line">${esc(w.buyer_nickname)}${w.buyer_meta ? " · " + esc(w.buyer_meta) : ""} / ${timeLabel(w.created_at)}</p>
    ${w.note ? `<p class="small-text">“${esc(w.note)}”</p>` : ""}
    <div class="card-actions">
      <button class="secondary-btn" data-want-sell="${w.id}" type="button">이 책 팔기</button>
    </div>
  </article>`).join("");
  $("#emptyWants").classList.toggle("hidden", wants.length > 0);
}
function myRequests() {
  return requests.filter((r) => r.buyer_id === actor.id || r.seller_id === actor.id);
}
function todoLabel(r) {
  const isBuyer = r.buyer_id === actor.id;
  if (r.status === "requested") return isBuyer ? "판매자 수락 대기 중" : "내가 수락할 차례예요";
  if (r.status === "accepted") return isBuyer ? "거래방에서 계좌 확인하고 이체할 차례예요" : "거래방에서 계좌를 안내할 차례예요";
  if (r.status === "paid") return isBuyer ? "판매자 이체 확인을 기다리는 중" : "이체 확인하고 책을 놔둘 차례예요";
  if (r.status === "dropped") return isBuyer ? "책 가져가고 수령 확인하세요" : "구매자 수령 확인 대기 중";
  if (r.status === "disputed") return "문제가 신고돼 거래가 중단됐어요";
  return "";
}
function isTodo(r) {
  const isBuyer = r.buyer_id === actor.id;
  return (r.status === "requested" && !isBuyer) || r.status === "accepted"
    || (r.status === "paid" && !isBuyer) || (r.status === "dropped" && isBuyer) || r.status === "disputed";
}
function renderTrades() {
  let mine = myRequests();
  if (tradeFilter === "todo") mine = mine.filter(isTodo);
  if (tradeFilter === "buy") mine = mine.filter((r) => r.buyer_id === actor.id);
  if (tradeFilter === "sell") mine = mine.filter((r) => r.seller_id === actor.id);
  $("#tradeList").innerHTML = mine.map((r) => {
    const role = r.buyer_id === actor.id ? "구매" : "판매";
    const other = r.buyer_id === actor.id ? r.seller_nickname : r.buyer_nickname;
    const cls = r.status === "completed" ? "done" : r.status === "disputed" ? "warn"
      : ["cancelled", "refunded"].includes(r.status) ? "muted" : "wait";
    const todo = todoLabel(r);
    return `<article class="trade-card">
      <span class="status-pill ${cls}">${STATUS_LABEL[r.status] || r.status}</span>
      <h3>${esc(r.listing_title || "책")}</h3>
      <p class="meta-line">${role} / 상대 ${esc(other || "")}</p>
      <p class="meta-line">${won(r.offer_price)} / ${timeLabel(r.created_at)}</p>
      ${todo ? `<p class="trade-todo">${esc(todo)}</p>` : ""}
      <div class="card-actions">
        <button class="primary-btn" data-open-trade="${r.id}" type="button">거래방 열기</button>
      </div>
    </article>`;
  }).join("");
  $("#emptyTrades").classList.toggle("hidden", mine.length > 0);
  const active = myRequests().filter(isTodo).length;
  for (const id of ["tradeBadge", "tradeBadgeDesktop"]) {
    const badge = document.getElementById(id);
    if (badge) { badge.textContent = active; badge.classList.toggle("hidden", active === 0); }
  }
}
function renderFavorites() {
  const arr = listings.filter((l) => favorites.has(l.id));
  $("#favoriteList").innerHTML = arr.map(listingCard).join("");
  $("#emptyFavorites").classList.toggle("hidden", arr.length > 0);
}
function renderProfileBtn() {
  $("#profileBtn").textContent = actor.onboarded
    ? actor.nickname + (actor.verified ? " ✓" : "")
    : "게스트 · 시작하기";
  const sellLine = $("#sellSellerLine");
  if (sellLine) {
    sellLine.innerHTML = actor.onboarded
      ? `<span>판매자로 표시돼요:</span><strong>${esc(actor.nickname)}</strong>${profileMeta() ? `<span>· ${esc(profileMeta())}</span>` : ""}${actor.verified ? '<span class="verified">✓ 학교 인증</span>' : ""}`
      : `<span>게스트로 둘러보는 중이에요. 매물을 올리려면 학교 인증부터 해주세요.</span>`;
  }
  const mode = $("#modeLabel");
  mode.textContent = useSupabase
    ? "● 실시간 공유 모드 — 친구들과 매물이 공유돼요"
    : "○ 데모 모드 — 내 브라우저에만 저장돼요 (Supabase 연결 시 공유)";
  mode.classList.toggle("live", useSupabase);
}
function renderAll() { renderMarket(); renderWants(); renderTrades(); renderFavorites(); renderProfileBtn(); }

/* ---------- 오버레이 시트 ---------- */
let lastFocus = null;
function openSheet(title, bodyHtml, footerHtml) {
  lastFocus = document.activeElement;
  $("#sheetTitle").textContent = title;
  $("#sheetBody").innerHTML = bodyHtml;
  const footer = $("#sheetFooter");
  if (footerHtml) { footer.innerHTML = footerHtml; footer.classList.remove("hidden"); }
  else { footer.innerHTML = ""; footer.classList.add("hidden"); }
  $("#overlay").classList.remove("hidden");
  $("#sheetBody").scrollTop = 0;
  $("#sheetBack").focus();
}
function closeSheet() {
  $("#overlay").classList.add("hidden");
  openRequestId = null;
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
$("#sheetBack").addEventListener("click", closeSheet);
$("#overlay").addEventListener("click", (e) => { if (e.target.id === "overlay") closeSheet(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#overlay").classList.contains("hidden")) closeSheet();
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("[data-open-listing]")) {
    e.preventDefault(); openListing(e.target.dataset.openListing);
  }
});

/* ---------- 거래 방법 안내 ---------- */
function openHow() {
  openSheet("거래 방식", `
    <div class="notice safe"><strong>핵심은 안 만나는 거예요.</strong> 시간·장소 조율 채팅 없이, 버튼만으로 거래가 진행돼요. 돈은 구매자가 판매자에게 직접 이체하고, 플랫폼은 돈을 보관하지 않아요.</div>
    <div class="info-card"><h3>구매자</h3>
      <div class="steps">
        <div class="step done"><div class="step-dot">1</div><div class="step-body"><strong>강의명으로 검색</strong><p>판수와 상태 체크를 확인하세요. 구판 경고가 뜨면 수업 판수와 비교하세요.</p></div></div>
        <div class="step done"><div class="step-dot">2</div><div class="step-body"><strong>구매 신청 · 가격 제안</strong><p>판매자가 수락하면 거래방이 열려요.</p></div></div>
        <div class="step done"><div class="step-dot">3</div><div class="step-body"><strong>거래방에서 계좌 확인 · 직접 이체</strong><p>계좌는 수락된 거래방에서만 안내돼요. 학교 인증 판매자인지, 후기는 어떤지 확인하고 이체하세요.</p></div></div>
        <div class="step done"><div class="step-dot">4</div><div class="step-body"><strong>지정 장소에서 가져가기</strong><p>판매자가 이체를 확인하고 책을 놔두면 사진과 위치를 보고 찾아가세요.</p></div></div>
        <div class="step done"><div class="step-dot">5</div><div class="step-body"><strong>수령 확인 · 후기</strong><p>책이 없거나 상태가 다르면 문제 알리기로 거래를 중단하고 채팅으로 협의하세요.</p></div></div>
      </div>
    </div>
    <div class="info-card"><h3>판매자</h3>
      <p class="small-text" style="font-size:14.5px">매물을 올리고 신청을 수락한 뒤, 거래방에서만 계좌를 안내하세요. 이체가 확인되면 지정 장소에 책을 놔두고 사진을 찍어 올리면 끝이에요. 구매자가 수령을 확인하면 후기가 남아요.</p>
    </div>
    <div class="notice warn"><strong>안전 수칙:</strong> 계좌는 거래방 밖(매물 설명·외부 메신저)에 공개하지 마세요. 사람이 다니고 CCTV가 있는 장소를 고르고, 책에 상대 닉네임 메모를 붙이면 찾기 쉬워요. 놔둔 사진은 분쟁 시 증거가 돼요. 전화번호·인스타는 주고받지 않아도 거래방 채팅으로 연락할 수 있어요.</div>
  `);
}

/* ---------- 매물 상세 ---------- */
function openListing(id) {
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  const pct = discountPct(l);
  const sameCourse = listings.filter((x) => x.course === l.course && x.id !== l.id && x.status === "available");
  const avg = sameCourse.length ? Math.round(sameCourse.reduce((s, x) => s + x.price, 0) / sameCourse.length) : null;
  const mine = l.seller_id === actor.id;
  const existing = requests.find((r) => r.listing_id === l.id && r.buyer_id === actor.id && !["cancelled", "refunded"].includes(r.status));
  openSheet("매물 상세", `<div class="detail">
    <div class="sheet-top">
      <div class="sheet-cover">${coverHTML(l, true)}</div>
      <div class="detail-head">
        <div class="course-label">${esc(l.course)} · ${esc(l.category)}</div>
        <h2>${esc(l.title)}</h2>
        <p class="meta-line">${esc(l.edition || "")} · 상태 ${esc(l.grade || "-")}</p>
        <p class="meta-line">${timeLabel(l.created_at)} 등록 · 희망 장소 ${esc(l.place || "협의")}</p>
        <div class="detail-price"><span class="price">${won(l.price)}</span>
          ${l.list_price ? `<span class="list-price">${won(l.list_price)}</span>` : ""}
          ${pct ? `<span class="discount">${pct}% 할인</span>` : ""}</div>
      </div>
    </div>
    <div class="tag-row">${gradeBadge(l)}${conditionTags(l)}</div>
    ${l.description ? `<div class="info-card"><h3>판매자 설명</h3><p class="small-text" style="font-size:14.5px;color:var(--text)">“${esc(l.description)}”</p></div>` : ""}
    <div class="info-card"><h3>책 정보</h3>
      <div class="info-row"><span>판수</span><strong>${esc(l.edition || "-")}</strong></div>
      <div class="info-row"><span>상태 등급</span><strong>${esc(l.grade || "-")}</strong></div>
      <div class="info-row"><span>정가</span><strong>${l.list_price ? won(l.list_price) : "-"}</strong></div>
      ${avg ? `<div class="info-row"><span>같은 강의 평균가</span><strong>${won(avg)} (${sameCourse.length}권)</strong></div>` : ""}
    </div>
    <div class="notice warn"><strong>판수 확인:</strong> 수업에서 쓰는 판수와 같은지 꼭 확인하세요. 구판이면 과제·페이지가 다를 수 있어요.</div>
    <div class="info-card"><div class="seller-row">
      <div class="avatar">${esc((l.seller_nickname || "?").slice(0, 1))}</div>
      <div>
        <strong>${esc(l.seller_nickname || "")}</strong>
        ${l.seller_verified ? '<span class="verified">학교 이메일 인증</span>' : ""}
        <div class="meta-line">${sellerMetaOf(l) ? esc(sellerMetaOf(l)) + " · " : ""}${l.seller_rating ? "평점 ★ " + Number(l.seller_rating).toFixed(1) : "아직 후기 없음"}</div>
      </div>
    </div></div>
    <div class="notice safe"><strong>안 만나고 거래:</strong> 구매 신청이 수락되면 거래방에서만 판매자 계좌를 안내해요. 직접 이체하고 판매자가 확인하면 지정 장소에 책을 놔두고 사진을 올려요. 플랫폼은 돈을 보관하지 않으니, 학교 인증과 후기를 확인하고 이체하세요.</div>
  </div>`, `
    <button class="secondary-btn" data-fav="${l.id}" type="button" aria-label="찜">${favorites.has(l.id) ? "♥ 찜" : "♡ 찜"}</button>
    <div class="footer-price"><strong>${won(l.price)}</strong><span>${pct ? pct + "% 할인" : ""}</span></div>
    ${mine ? `<button class="primary-btn" data-go-trades type="button">내 매물 · 거래함</button>`
      : existing ? `<button class="primary-btn" data-open-trade="${existing.id}" type="button">거래방 열기</button>`
      : l.status !== "available" ? `<button class="primary-btn" disabled type="button">${l.status === "sold" ? "판매완료" : "예약중"}</button>`
      : `<button class="primary-btn" data-buy="${l.id}" type="button">구매 신청</button>`}
  `);
}

/* ---------- 구매 신청 / 가격 제안 ---------- */
function openBuyForm(id) {
  if (!requireOnboarded("구매 신청")) return;
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  const offers = [l.price, Math.round(l.price * 0.9 / 500) * 500, Math.round(l.price * 0.8 / 500) * 500]
    .filter((v, i, a) => v > 0 && a.indexOf(v) === i);
  openSheet("구매 신청", `<form id="buyForm" class="form-card">
    <p class="small-text" style="font-size:15px;color:var(--text)"><strong>${esc(l.title)}</strong> · ${esc(l.course)} · ${esc(l.edition || "")} · 상태 ${esc(l.grade || "-")}</p>
    <div class="field">
      <span class="field-label">제안 가격</span>
      <div class="choice-row" id="offerChoices">
        ${offers.map((v, i) => `<button class="choice ${i === 0 ? "active" : ""}" data-offer="${v}" type="button">${won(v)}${i === 0 ? "<small>판매가</small>" : `<small>${Math.round((1 - v / l.price) * 100)}% 제안</small>`}</button>`).join("")}
      </div>
    </div>
    <label class="field">직접 입력(원)
      <input name="offerPrice" type="number" inputmode="numeric" min="0" step="500" value="${l.price}" required />
      <small class="field-hint">판매자가 수락하면 거래방이 열리고, 그 안에서만 계좌를 안내받아 직접 이체해요. 지금 돈이 나가진 않아요.</small>
    </label>
    <label class="field">판매자에게 한마디 <small class="optional">선택</small>
      <input name="message" placeholder="예: 오늘 바로 이체할게요" />
    </label>
    <button class="primary-btn full" type="submit">구매 신청하기</button>
  </form>`);
  const form = $("#buyForm");
  $$("#offerChoices .choice").forEach((b) => b.addEventListener("click", () => {
    $$("#offerChoices .choice").forEach((x) => x.classList.toggle("active", x === b));
    fieldOf(form, "offerPrice").value = b.dataset.offer;
  }));
  fieldOf(form, "offerPrice").addEventListener("input", () => $$("#offerChoices .choice").forEach((x) => x.classList.remove("active")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]");
    setBusy(btn, true, "신청 중…");
    const fd = new FormData(form);
    try {
      const req = await dbInsert("requests", {
        listing_id: l.id, listing_title: l.title,
        buyer_id: actor.id, buyer_nickname: actor.nickname,
        seller_id: l.seller_id, seller_nickname: l.seller_nickname,
        /* schema.sql에 메타 컬럼이 없어 Supabase 모드에서는 보내지 않는다 (데모 모드에서만 저장) */
        ...(useSupabase ? {} : { buyer_meta: profileMeta(), seller_meta: sellerMetaOf(l) }),
        offer_price: Number(fd.get("offerPrice")) || l.price,
        status: "requested", place: l.place || PLACES[0],
      });
      if (useSupabase) requests.unshift(req);
      await addMessage(req.id, `구매 신청이 도착했어요. 제안가 ${won(req.offer_price)}`, true);
      const msg = String(fd.get("message") || "").trim();
      if (msg) await addMessage(req.id, msg, false);
      toast("구매 신청했어요");
      await refresh(true);
      openTrade(req.id);
    } catch (err) { console.error(err); toast("신청에 실패했어요"); setBusy(btn, false); }
  });
}
async function addMessage(requestId, body, isSystem) {
  const row = {
    request_id: requestId, sender_id: isSystem ? "system" : actor.id,
    sender_nickname: isSystem ? "시스템" : actor.nickname, body, is_system: Boolean(isSystem),
  };
  const saved = await dbInsert("messages", row);
  if (useSupabase) messages.push(saved);
  return saved;
}

/* ---------- 거래방 (진행 + 채팅) ---------- */
const FLOW = [
  ["requested", "구매 신청", "판매자가 수락하면 거래방이 열려요"],
  ["accepted", "수락 · 계좌 안내", "계좌는 이 거래방에서만 안내돼요"],
  ["paid", "직접 이체 · 확인", "구매자가 이체하고 판매자가 확인해요. 플랫폼은 돈을 보관하지 않아요"],
  ["dropped", "지정 장소 놔두기", "사진 인증 후 구매자가 가져가요"],
  ["completed", "수령 확인 · 후기", "구매자가 확인하면 거래가 끝나고 후기를 남겨요"],
];
function stepIndex(status) {
  if (status === "disputed") return 3;
  if (["cancelled", "refunded"].includes(status)) return -1;
  return FLOW.findIndex((f) => f[0] === status);
}
function openTrade(id) {
  const r = requests.find((x) => x.id === id);
  if (!r) { toast("거래를 찾을 수 없어요"); return; }
  openRequestId = id;
  const isBuyer = r.buyer_id === actor.id;
  const isSeller = r.seller_id === actor.id;
  const demoOther = !useSupabase && String(isBuyer ? r.seller_id : r.buyer_id).startsWith("demo-");
  const idx = stepIndex(r.status);
  const steps = FLOW.map((f, i) => `<div class="step ${idx > i || r.status === "completed" ? "done" : i === idx ? "current" : ""}">
      <div class="step-dot">${idx > i || r.status === "completed" ? "✓" : i + 1}</div>
      <div class="step-body"><strong>${f[1]}</strong><p>${f[2]}</p></div>
    </div>`).join("");

  let actions = "";
  if (r.status === "requested") {
    if (isSeller) actions = `<button class="primary-btn" data-act="accept" type="button">수락하기</button><button class="danger-btn" data-act="cancel" type="button">거절</button>`;
    else if (isBuyer) actions = `${demoOther ? `<button class="secondary-btn" data-act="accept" type="button">판매자 수락 체험</button>` : ""}<button class="danger-btn" data-act="cancel" type="button">신청 취소</button>`;
  } else if (r.status === "accepted") {
    const accountForm = `<form id="accountForm" class="account-form">
        <p class="small-text" style="margin:0">계좌는 이 거래방에서만 안내돼요. 매물 설명이나 외부 메신저에는 공개하지 마세요.</p>
        <div class="form-grid">
          <label class="field">은행<input name="bank" required placeholder="예: 국민" autocomplete="off" /></label>
          <label class="field">계좌번호<input name="account" required inputmode="numeric" placeholder="숫자만 입력" autocomplete="off" /></label>
        </div>
        <label class="field">예금주<input name="holder" required placeholder="예: 홍길동" autocomplete="off" /></label>
        <button class="primary-btn full" type="submit">거래방에 계좌 안내하기</button>
      </form>`;
    actions = isSeller ? accountForm
      : isBuyer ? `<div class="notice" style="margin:0">판매자가 이 거래방에서 계좌를 안내하면 <strong>${won(r.offer_price)}</strong>를 직접 이체해주세요. 플랫폼은 돈을 보관하지 않아요.</div>
        ${demoOther ? `<button class="secondary-btn" data-act="demoAccount" type="button">판매자 계좌 안내 체험</button>` : ""}
        <button class="primary-btn" data-act="pay" type="button">이체했어요 (${won(r.offer_price)})</button>`
      : "";
  } else if (r.status === "paid") {
    actions = (isSeller || demoOther)
      ? `<p class="small-text" style="margin:0">입금 내역에서 ${won(r.offer_price)} 이체를 먼저 확인해주세요.</p>
         <button class="primary-btn" data-act="dropForm" type="button">${demoOther && isBuyer ? "판매자 이체 확인 · 놔두기 체험" : "이체 확인했어요 · 책 놔두고 사진 인증"}</button>`
      : `<p class="small-text">판매자가 이체를 확인하고 지정 장소에 책을 놔두길 기다리는 중이에요.</p>`;
  } else if (r.status === "dropped") {
    actions = isBuyer
      ? `<button class="primary-btn" data-act="confirm" type="button">수령 완료</button><button class="danger-btn" data-act="dispute" type="button">책이 없어요 · 문제 알리고 거래 중단</button>`
      : `<p class="small-text">구매자 수령 확인을 기다리는 중이에요.</p>`;
  } else if (r.status === "disputed") {
    actions = `<div class="notice warn" style="margin:0"><strong>거래 중단 중.</strong> 책이 없거나 상태가 달라서 문제가 신고됐어요. 플랫폼이 돈을 보관하지 않으니, 아래 채팅으로 상대와 협의해주세요. 놔두기 사진이 증거가 돼요.</div>
      ${isSeller ? `<button class="danger-btn" data-act="refund" type="button">직접 환불했어요 · 거래 중단</button>` : ""}
      ${isBuyer ? `<button class="secondary-btn" data-act="undispute" type="button">문제 해결됨 · 거래 재개</button>` : ""}`;
  } else if (r.status === "completed") {
    actions = `<div class="notice safe" style="margin:0"><strong>거래 완료.</strong> ${won(r.offer_price)} 직접 이체 거래가 끝났어요.</div>
      ${isBuyer && !r.review_rating ? `<p class="small-text" style="margin:4px 0 0">판매자는 어땠나요?</p>
        <div class="review-row">${[5, 4, 3].map((n) => `<button data-review="${n}" type="button" aria-label="${n}점 후기">★ ${n}</button>`).join("")}</div>` : ""}
      ${r.review_rating ? `<p class="small-text">후기 ★ ${r.review_rating}점을 남겼어요.</p>` : ""}`;
  } else if (["cancelled", "refunded"].includes(r.status)) {
    actions = `<div class="notice warn" style="margin:0">이 거래는 ${r.status === "cancelled" ? "취소" : "중단되고 직접 환불"}됐어요. 매물은 다시 판매 중으로 돌아갔어요.</div>`;
  }

  const chat = messages.filter((m) => m.request_id === id).map((m) => {
    if (m.is_system) return `<div class="msg system">${esc(m.body)}</div>`;
    const mine = m.sender_id === actor.id;
    return `<div class="msg ${mine ? "mine" : "theirs"}"><div class="msg-meta">${esc(m.sender_nickname)} · ${timeLabel(m.created_at)}</div>${esc(m.body)}</div>`;
  }).join("") || `<p class="small-text">아직 메시지가 없어요. 책이 없거나 못 찾을 때 여기서 연락하세요.</p>`;

  const pillCls = r.status === "completed" ? "done" : r.status === "disputed" ? "warn"
    : ["cancelled", "refunded"].includes(r.status) ? "muted" : "wait";
  openSheet("거래방", `
    <div>
      <span class="status-pill ${pillCls}">${STATUS_LABEL[r.status] || r.status}</span>
      <h2 style="margin:8px 0 4px;font-size:21px;font-weight:800">${esc(r.listing_title || "책")}</h2>
      <p class="meta-line">${isBuyer ? "구매" : "판매"} / 상대 ${esc(isBuyer ? r.seller_nickname : r.buyer_nickname)}${(isBuyer ? r.seller_meta : r.buyer_meta) ? " · " + esc(isBuyer ? r.seller_meta : r.buyer_meta) : ""}</p>
      <p class="meta-line">내 프로필 ${esc(actor.nickname)}${profileMeta() ? " · " + esc(profileMeta()) : ""}${actor.verified ? ' · <span class="verified">✓ 학교 인증</span>' : ""}</p>
    <p class="meta-line">${won(r.offer_price)} / 지정 장소 ${esc(r.place || "협의")}</p>
    </div>
    ${r.drop_note || r.drop_time ? `<div class="notice safe"><strong>놔두기 정보:</strong> ${esc(r.place || "")} ${r.drop_time ? "· " + esc(r.drop_time) : ""}${r.drop_note ? "<br>" + esc(r.drop_note) : ""}${r.drop_photo ? `<img class="photo-preview" src="${esc(r.drop_photo)}" alt="놔두기 사진 인증" />` : ""}</div>` : ""}
    <div class="info-card"><h3>거래 진행</h3><div class="steps">${steps}</div>
      <div class="card-actions" style="flex-direction:column;align-items:stretch">${actions}</div>
    </div>
    <div class="info-card"><h3>거래 채팅</h3>
      <p class="small-text" style="margin-top:-4px">전화번호·인스타 없이 이 거래 안에서만 연락해요. 책이 없어지거나 못 찾으면 여기서 바로 말하세요.</p>
      <div class="chat-wrap" id="chatWrap">${chat}</div>
    </div>`,
    `<form id="chatForm" class="chat-input-row">
       <input name="body" placeholder="메시지 입력" autocomplete="off" aria-label="메시지 입력" />
       <button type="submit">보내기</button>
     </form>`);

  const wrap = $("#chatWrap");
  if (wrap) wrap.scrollTop = wrap.scrollHeight;

  $("#chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = fieldOf(e.target, "body");
    const body = input.value.trim();
    if (!body) return;
    input.value = "";
    try {
      await addMessage(id, body, false);
      if (!useSupabase && demoOther) {
        await dbInsert("messages", {
          request_id: id, sender_id: isBuyer ? r.seller_id : r.buyer_id,
          sender_nickname: isBuyer ? r.seller_nickname : r.buyer_nickname,
          body: "네, 확인했어요!", is_system: false,
        });
      }
      openTrade(id);
    } catch (err) { console.error(err); toast("메시지 전송에 실패했어요"); }
  });

  const accountForm = $("#accountForm");
  if (accountForm) accountForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(accountForm);
    const bank = String(fd.get("bank") || "").trim();
    const account = String(fd.get("account") || "").replace(/[^0-9-]/g, "");
    const holder = String(fd.get("holder") || "").trim();
    if (!bank || !account || !holder) { toast("은행·계좌번호·예금주를 모두 입력해주세요"); return; }
    const btn = accountForm.querySelector("[type=submit]");
    setBusy(btn, true, "안내 중…");
    try {
      await addMessage(r.id, `계좌 안내: ${bank} ${account} (${holder}) · ${won(r.offer_price)} 이체해주세요`, false);
      toast("거래방에 계좌를 안내했어요");
      await refresh(true); openTrade(r.id);
    } catch (err) { console.error(err); toast("계좌 안내에 실패했어요"); setBusy(btn, false); }
  });

  $$("[data-act]", $("#sheetBody")).forEach((btn) => btn.addEventListener("click", () => tradeAction(r, btn)));
  $$("[data-review]", $("#sheetBody")).forEach((btn) => btn.addEventListener("click", async () => {
    await dbUpdate("requests", r.id, { review_rating: Number(btn.dataset.review) });
    r.review_rating = Number(btn.dataset.review);
    await addMessage(r.id, `구매자가 ★${btn.dataset.review} 후기를 남겼어요`, true);
    toast("후기를 남겼어요");
    await refresh(true); openTrade(r.id);
  }));
}

async function setRequestStatus(r, status, systemMsg, listingStatus) {
  const updated = await dbUpdate("requests", r.id, { status });
  if (useSupabase && updated) Object.assign(r, updated); else r.status = status;
  if (listingStatus && r.listing_id) {
    await dbUpdate("listings", r.listing_id, { status: listingStatus });
    const l = listings.find((x) => x.id === r.listing_id);
    if (l) l.status = listingStatus;
  }
  if (systemMsg) await addMessage(r.id, systemMsg, true);
  await refresh(true);
  const fresh = requests.find((x) => x.id === r.id) || r;
  openTrade(fresh.id);
}
async function tradeAction(r, btn) {
  const act = btn.dataset.act;
  if (act === "dropForm") return openDropForm(r);
  setBusy(btn, true);
  try {
    if (act === "accept") await setRequestStatus(r, "accepted", "판매자가 수락했어요. 판매자는 이 거래방에서만 계좌를 안내해주세요", "reserved");
    else if (act === "cancel") await setRequestStatus(r, "cancelled", "거래가 취소됐어요", "available");
    else if (act === "demoAccount") {
      await dbInsert("messages", {
        request_id: r.id, sender_id: r.seller_id, sender_nickname: r.seller_nickname,
        body: `계좌 안내: 데모은행 000-0000-0000 (${r.seller_nickname}) · ${won(r.offer_price)} 이체해주세요 (체험용 가짜 계좌예요)`,
        is_system: false,
      });
      await refresh(true); openTrade(r.id);
    }
    else if (act === "pay") await setRequestStatus(r, "paid", `구매자가 ${won(r.offer_price)}를 이체했어요. 판매자는 입금을 확인하고 지정 장소에 책을 놔둬주세요`);
    else if (act === "confirm") await setRequestStatus(r, "completed", "구매자가 수령을 확인했어요. 거래가 완료됐어요", "sold");
    else if (act === "dispute") await setRequestStatus(r, "disputed", "구매자가 문제를 알렸어요. 거래가 중단됐으니 채팅으로 협의해주세요");
    else if (act === "undispute") await setRequestStatus(r, "dropped", "문제가 해결돼서 거래가 재개됐어요");
    else if (act === "refund") await setRequestStatus(r, "refunded", "판매자가 직접 환불하고 거래를 중단했어요", "available");
  } catch (err) { console.error(err); toast("처리에 실패했어요"); setBusy(btn, false); }
}
function openDropForm(r) {
  openSheet("책 놔두기", `<form id="dropForm" class="form-card">
    <div class="field">
      <span class="field-label">지정 장소</span>
      <div class="choice-row wrap" id="dropPlaceChoices">
        ${PLACES.map((p) => `<button class="choice ${p === r.place ? "active" : ""}" data-place="${esc(p)}" type="button">${esc(p)}</button>`).join("")}
      </div>
      <small class="field-hint">사람이 다니고 CCTV가 있는 곳이 안전해요.</small>
    </div>
    <label class="field">놔둘 시간 <em class="req">필수</em>
      <input name="dropTime" placeholder="예: 오늘 오후 3시" required />
    </label>
    <label class="field">위치 설명 <small class="optional">선택</small>
      <input name="dropNote" placeholder="예: 로비 의자 옆, 닉네임 메모 붙여뒀어요" />
    </label>
    <label class="field">사진 인증 <small class="optional">선택이지만 권장</small>
      <input name="photo" type="file" accept="image/*" />
      <small class="field-hint">사진은 분쟁이 생겼을 때 증거가 돼요.</small>
    </label>
    <button class="primary-btn full" type="submit">놔두기 완료</button>
  </form>`);
  let place = r.place || PLACES[0];
  $$("#dropPlaceChoices .choice").forEach((b) => b.addEventListener("click", () => {
    place = b.dataset.place;
    $$("#dropPlaceChoices .choice").forEach((x) => x.classList.toggle("active", x === b));
  }));
  $("#dropForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector("[type=submit]");
    const fd = new FormData(form);
    const file = fd.get("photo");
    let photoData = "";
    if (file && file.size) {
      if (file.size > 900000) { toast("사진이 너무 커요. 작은 사진으로 올려주세요"); return; }
      photoData = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
    }
    setBusy(btn, true, "저장 중…");
    try {
      const patch = { status: "dropped", place, drop_time: String(fd.get("dropTime")), drop_note: String(fd.get("dropNote") || ""), drop_photo: photoData };
      const updated = await dbUpdate("requests", r.id, patch);
      if (useSupabase && updated) Object.assign(r, updated); else Object.assign(r, patch);
      await addMessage(r.id, `판매자가 이체를 확인하고 ${patch.place}에 책을 놔뒀어요 (${patch.drop_time}). 가져간 뒤 수령 완료를 눌러주세요`, true);
      toast("놔두기 완료");
      await refresh(true);
      openTrade(r.id);
    } catch (err) { console.error(err); toast("저장에 실패했어요"); setBusy(btn, false); }
  });
}

/* ---------- 구해요 / 프로필 ---------- */
function openWantForm(prefill) {
  if (!requireOnboarded("구해요 올리기")) return;
  openSheet("구해요 올리기", `<form id="wantForm" class="form-card">
    <label class="field">강의명 <em class="req">필수</em>
      <input name="course" required value="${esc(prefill?.course || "")}" placeholder="예: 식품미생물학" /></label>
    <label class="field">책 제목 <em class="req">필수</em>
      <input name="title" required value="${esc(prefill?.title || "")}" placeholder="예: 식품미생물학" /></label>
    <label class="field">희망 가격 이하(원) <small class="optional">선택</small>
      <input name="maxPrice" type="number" inputmode="numeric" min="0" step="500" placeholder="15000" /></label>
    <label class="field">메모 <small class="optional">선택</small>
      <input name="note" placeholder="예: 깨끗한 거면 바로 살게요" /></label>
    <button class="primary-btn full" type="submit">구해요 올리기</button>
  </form>`);
  $("#wantForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("[type=submit]");
    setBusy(btn, true, "올리는 중…");
    const fd = new FormData(e.target);
    try {
      const row = await dbInsert("wants", {
        course: String(fd.get("course")).trim(), title: String(fd.get("title")).trim(),
        max_price: Number(fd.get("maxPrice")) || null, note: String(fd.get("note") || "").trim(),
        buyer_id: actor.id, buyer_nickname: actor.nickname,
        ...(useSupabase ? {} : { buyer_meta: profileMeta() }),
      });
      if (useSupabase) wants.unshift(row);
      toast("구해요를 올렸어요");
      closeSheet(); switchTab("wants"); await refresh(true);
    } catch (err) { console.error(err); toast("등록에 실패했어요"); setBusy(btn, false); }
  });
}
const OB_DEPTS = ["식품영양학과", "외식조리학과", "경영학과", "간호학과", "컴퓨터공학과", "소프트웨어공학부", "관광경영학과", "행정학과", "심리상담학과", "유아교육과", "기타 학과"];
const OB_GRADES = ["1학년", "2학년", "3학년", "4학년", "대학원"];
function openProfile() {
  const mine = myRequests();
  const done = mine.filter((r) => r.status === "completed").length;
  const deptOptions = ['<option value="">학과를 골라주세요</option>']
    .concat(OB_DEPTS.map((d) => `<option ${actor.dept === d ? "selected" : ""}>${esc(d)}</option>`)).join("");
  const gradeOptions = ['<option value="">학년을 골라주세요</option>']
    .concat(OB_GRADES.map((g) => `<option ${actor.gradeYear === g ? "selected" : ""}>${esc(g)}</option>`)).join("");
  openSheet("내 정보", `<form id="profileForm" class="form-card">
    <div class="seller-row">
      <div class="avatar">${esc((actor.nickname || "?").slice(0, 1))}</div>
      <div>
        <strong>${esc(actor.onboarded ? actor.nickname : "게스트")}</strong>
        ${actor.verified ? '<span class="verified">✓ 학교 인증</span>' : ""}
        <div class="meta-line">${actor.onboarded
          ? `${profileMeta() ? esc(profileMeta()) + " · " : ""}완료한 거래 ${done}건 · 찜 ${favorites.size}권`
          : "둘러보기 중이에요. 거래하려면 학교 인증부터 해주세요."}</div>
        ${actor.interests.length ? `<div class="meta-line">관심: ${esc(actor.interests.join(", "))}</div>` : ""}
        ${actor.email ? `<div class="meta-line">${esc(actor.email)} (상대에게는 안 보여요)</div>` : ""}
      </div>
    </div>
    ${actor.onboarded ? "" : `<button class="primary-btn full" id="startOnboardingBtn" type="button">학교 이메일로 시작하기</button>`}
    <label class="field">닉네임
      <input name="nickname" required maxlength="20" value="${esc(actor.nickname)}" /></label>
    <div class="form-grid">
      <label class="field">학과
        <select name="dept">${deptOptions}</select></label>
      <label class="field">학년
        <select name="gradeYear">${gradeOptions}</select></label>
    </div>
    <p class="form-note">닉네임과 학과·학년만 거래 상대에게 보여요. 이메일과 실명은 공개되지 않아요. 계좌번호는 프로필에 저장하지 않고, 수락된 거래방에서만 안내해요.</p>
    <button class="primary-btn full" type="submit">저장</button>
    <p class="small-text">현재 모드: ${useSupabase ? "Supabase 실시간 공유" : "데모 (localStorage, 친구와 공유 안 됨)"}<br>돈은 거래방에서 안내받은 계좌로 직접 이체해요. 플랫폼은 돈을 보관하지 않아요.</p>
  </form>`);
  const startBtn = $("#startOnboardingBtn");
  if (startBtn) startBtn.addEventListener("click", () => { closeSheet(); showOnboarding(); });
  $("#profileForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    actor.nickname = String(fd.get("nickname")).trim() || actor.nickname;
    actor.dept = String(fd.get("dept") || "");
    actor.gradeYear = String(fd.get("gradeYear") || "");
    saveActor(); renderAll(); toast("저장했어요"); closeSheet();
  });
}


/* ---------- 첫 방문 온보딩 ----------
   학교 이메일 → 인증번호(데모) → 닉네임·학과·학년 → 관심 강의 → 완료.
   완료하면 actor.onboarded=true로 저장돼 다음 방문부터 안 뜬다.
   둘러보기(게스트)로 건너뛰면 actor.guest=true로 저장돼 역시 다시 안 뜨고,
   구매 신청/책 팔기/구해요를 누를 때 온보딩이 다시 열린다.
   Supabase 연결 시 sendCode/verifyCode만 실제 이메일 인증으로 교체하면 된다. */
const OB_ORDER = ["start", "email", "code", "profile", "interests", "done"];
const OB_PROGRESS = {
  start: ["시작하기", "", 0], email: ["학교 이메일", "1 / 5", 20],
  code: ["인증번호", "2 / 5", 40], profile: ["프로필", "3 / 5", 60],
  interests: ["관심 설정", "4 / 5", 80], done: ["완료", "5 / 5", 100],
};
const OB_INTEREST_DEPTS = ["식품영양학과", "외식조리학과", "경영학과", "간호학과", "컴퓨터공학과", "관광경영학과", "행정학과", "심리상담학과"];
const OB_INTEREST_COURSES = ["식품유통론", "영양학개론", "조리원리", "마케팅원론", "해부생리학", "자료구조", "교양 필수", "토익·자격증"];
let obState = { email: "", nick: "", dept: "", gradeYear: "", interests: [] };
let obScreen = "start";
let obResendTimer = null;

function requireOnboarded(actionLabel) {
  if (actor.onboarded) return true;
  toast(`${actionLabel} 전에 학교 인증부터 해주세요`);
  showOnboarding();
  return false;
}
function obShow(name) {
  obScreen = name;
  $$(".ob-screen").forEach((el) => el.classList.toggle("active", el.dataset.obScreen === name));
  const [label, count, pct] = OB_PROGRESS[name];
  $("#obProgressLabel").textContent = label;
  $("#obProgressCount").textContent = count;
  $("#obProgressFill").style.width = pct + "%";
  $("#onboarding").scrollTop = 0;
  const first = $(`[data-ob-screen="${name}"] input, [data-ob-screen="${name}"] select`);
  if (first && name !== "done") { try { first.focus({ preventScroll: true }); } catch (_) {} }
}
function showOnboarding() {
  obState = {
    email: actor.email || "", nick: actor.onboarded ? actor.nickname : "",
    dept: actor.dept || "", gradeYear: actor.gradeYear || "",
    interests: [...actor.interests],
  };
  $("#obEmailInput").value = obState.email;
  $("#obNickInput").value = obState.nick;
  $("#obDeptSelect").value = obState.dept;
  $$("#obGradeRow .choice").forEach((b) => {
    const on = b.dataset.obGrade === obState.gradeYear;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
  });
  $$(".ob-chip").forEach((c) => {
    const on = obState.interests.includes(c.textContent);
    c.classList.toggle("active", on);
    c.setAttribute("aria-pressed", on ? "true" : "false");
  });
  obCheckEmail(false); obClearCode(); obCheckProfile(); obRenderInterests();
  $("#onboarding").classList.remove("hidden");
  document.body.classList.add("ob-open");
  obShow("start");
}
function hideOnboarding() {
  $("#onboarding").classList.add("hidden");
  document.body.classList.remove("ob-open");
  if (obResendTimer) { clearInterval(obResendTimer); obResendTimer = null; }
}
function obGuest() {
  actor.guest = true;
  saveActor(); hideOnboarding(); renderAll(); switchTab("market");
  toast("둘러보기 모드예요. 거래할 때 학교 인증하면 돼요");
}
/* 이메일 단계 — Supabase 연결 시 이 두 함수만 실제 인증으로 교체 */
function obSendCode(email) { /* 데모: 실제 메일은 안 감 */ return Promise.resolve(); }
function obVerifyCode(email, code) { /* 데모: 아무 6자리나 통과 */ return Promise.resolve(/^\d{6}$/.test(code)); }
function obCheckEmail(showMsg) {
  const input = $("#obEmailInput"), msg = $("#obEmailMsg");
  const v = input.value.trim().toLowerCase();
  const ok = /^[^\s@]+@pcu\.ac\.kr$/.test(v);
  input.classList.toggle("invalid", Boolean(v) && !ok);
  input.classList.toggle("valid", ok);
  $("#obEmailNext").disabled = !ok;
  if (ok) { msg.textContent = "✓ 배재대 이메일이 맞아요."; msg.className = "ob-msg ok"; }
  else if (!v) { msg.textContent = showMsg ? "학교 이메일을 적어주세요." : ""; msg.className = "ob-msg err"; }
  else if (v.includes("@") && !/@pcu\.ac\.kr$/.test(v)) {
    msg.textContent = "@pcu.ac.kr 이메일만 쓸 수 있어요. 학교 웹메일 주소를 확인해주세요.";
    msg.className = "ob-msg err";
  } else {
    msg.textContent = "이메일 형식이 맞는지 확인해주세요. 예: hong@pcu.ac.kr";
    msg.className = "ob-msg err";
  }
  return ok;
}
function obCodeInputs() { return $$("#obCodeRow input"); }
function obCheckCode() {
  const v = obCodeInputs().map((i) => i.value).join("");
  const ok = /^\d{6}$/.test(v);
  $("#obCodeNext").disabled = !ok;
  const msg = $("#obCodeMsg");
  msg.textContent = ok ? "✓ 여섯 자리 다 적었어요. (데모라 아무 번호나 통과해요)"
    : v.length ? `${v.length} / 6자리 입력했어요.` : "";
  msg.className = "ob-msg" + (ok ? " ok" : "");
  return ok;
}
function obClearCode() {
  obCodeInputs().forEach((i) => { i.value = ""; i.classList.remove("invalid"); });
  obCheckCode();
}
function obStartResendTimer() {
  let left = 30;
  const btn = $("#obResendBtn"), timer = $("#obResendTimer");
  btn.disabled = true;
  timer.textContent = `(${left}초 뒤 가능)`;
  if (obResendTimer) clearInterval(obResendTimer);
  obResendTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(obResendTimer); obResendTimer = null;
      btn.disabled = false; timer.textContent = "";
    } else timer.textContent = `(${left}초 뒤 가능)`;
  }, 1000);
}
function obCheckProfile() {
  const nick = $("#obNickInput").value.trim();
  const dept = $("#obDeptSelect").value;
  $("#obNickCount").textContent = `${nick.length}/10`;
  const nickOk = nick.length >= 2 && nick.length <= 10;
  const nickInput = $("#obNickInput"), nickMsg = $("#obNickMsg");
  nickInput.classList.toggle("invalid", Boolean(nick) && !nickOk);
  nickInput.classList.toggle("valid", nickOk);
  if (!nick) nickMsg.textContent = "";
  else if (nick.length < 2) { nickMsg.textContent = "닉네임은 2자 이상으로 적어주세요."; nickMsg.className = "ob-msg err"; }
  else if (nick.length > 10) { nickMsg.textContent = `닉네임은 10자까지 쓸 수 있어요. ${nick.length - 10}자 줄여주세요.`; nickMsg.className = "ob-msg err"; }
  else { nickMsg.textContent = "✓ 쓸 수 있는 닉네임이에요."; nickMsg.className = "ob-msg ok"; }
  const ok = nickOk && Boolean(dept) && Boolean(obState.gradeYear);
  $("#obProfileNext").disabled = !ok;
  const msg = $("#obProfileMsg");
  if (ok || !nickOk) msg.textContent = "";
  else {
    msg.textContent = !dept && !obState.gradeYear ? "학과와 학년을 골라주세요."
      : !dept ? "학과를 골라주세요." : "학년을 골라주세요.";
    msg.className = "ob-msg err";
  }
  $("#obTrustName").textContent = nick || "닉네임";
  $("#obTrustAvatar").textContent = nick ? nick.charAt(0) : "?";
  $("#obTrustMeta").textContent = `${dept || "학과"} ${obState.gradeYear || "학년"}`;
  return ok;
}
function obRenderInterests() {
  const n = obState.interests.length;
  $("#obInterestMsg").textContent = n ? `${n}개 골랐어요: ${obState.interests.join(", ")}` : "";
  $("#obInterestNext").textContent = n ? `다 골랐어요 (${n}개)` : "다 골랐어요";
}
function obFinish() {
  actor = {
    ...actor,
    nickname: obState.nick, email: obState.email,
    dept: obState.dept, gradeYear: obState.gradeYear,
    interests: [...obState.interests],
    verified: true, onboarded: true, guest: false,
  };
  saveActor(); renderAll();
  $("#obCardName").textContent = actor.nickname;
  $("#obCardMeta").textContent = profileMeta();
  $("#obCardEmail").textContent = `인증한 이메일: ${actor.email} (상대에게는 안 보여요)`;
  $("#obCardInterests").innerHTML = actor.interests.length
    ? actor.interests.map((label) => `<span>${esc(label)}</span>`).join("")
    : "<span>관심 설정은 나중에 해도 돼요</span>";
  obShow("done");
}
function initOnboarding() {
  const buildChips = (elId, options) => {
    const wrap = document.getElementById(elId);
    options.forEach((label) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "ob-chip"; btn.textContent = label;
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        const on = btn.classList.toggle("active");
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        const i = obState.interests.indexOf(label);
        if (on && i < 0) obState.interests.push(label);
        if (!on && i > -1) obState.interests.splice(i, 1);
        obRenderInterests();
      });
      wrap.appendChild(btn);
    });
  };
  buildChips("obDeptChips", OB_INTEREST_DEPTS);
  buildChips("obCourseChips", OB_INTEREST_COURSES);

  $("#obStartBtn").addEventListener("click", () => obShow("email"));
  $$("[data-ob-guest]").forEach((b) => b.addEventListener("click", obGuest));
  $$("[data-ob-back]").forEach((b) => b.addEventListener("click", () => {
    const idx = OB_ORDER.indexOf(obScreen);
    if (idx > 0) obShow(OB_ORDER[idx - 1]);
  }));

  const emailInput = $("#obEmailInput");
  emailInput.addEventListener("input", () => obCheckEmail(false));
  emailInput.addEventListener("blur", () => obCheckEmail(true));
  emailInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("#obEmailNext").disabled) $("#obEmailNext").click(); });
  $("#obEmailNext").addEventListener("click", async () => {
    if (!obCheckEmail(true)) return;
    obState.email = emailInput.value.trim().toLowerCase();
    $("#obCodeEmailEcho").textContent = obState.email;
    await obSendCode(obState.email);
    obClearCode(); obStartResendTimer();
    obShow("code");
  });

  obCodeInputs().forEach((input, idx) => {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(0, 1);
      input.classList.remove("invalid");
      if (input.value && idx < 5) obCodeInputs()[idx + 1].focus();
      obCheckCode();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !input.value && idx > 0) obCodeInputs()[idx - 1].focus();
      if (e.key === "Enter" && !$("#obCodeNext").disabled) $("#obCodeNext").click();
    });
    input.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = ((e.clipboardData || window.clipboardData).getData("text") || "").replace(/\D/g, "").slice(0, 6);
      text.split("").forEach((ch, i) => { if (obCodeInputs()[i]) obCodeInputs()[i].value = ch; });
      obCodeInputs()[Math.min(text.length, 5)].focus();
      obCheckCode();
    });
  });
  $("#obResendBtn").addEventListener("click", async () => {
    await obSendCode(obState.email);
    const msg = $("#obCodeMsg");
    msg.textContent = "데모라 실제로 다시 보내지는 않았어요. 아무 6자리나 넣어보세요.";
    msg.className = "ob-msg ok";
    obStartResendTimer();
  });
  $("#obCodeNext").addEventListener("click", async () => {
    const code = obCodeInputs().map((i) => i.value).join("");
    if (!obCheckCode() || !(await obVerifyCode(obState.email, code))) {
      obCodeInputs().forEach((i) => { if (!i.value) i.classList.add("invalid"); });
      const msg = $("#obCodeMsg");
      msg.textContent = "숫자 6자리를 모두 입력해주세요.";
      msg.className = "ob-msg err";
      return;
    }
    obShow("profile");
  });

  $("#obNickInput").addEventListener("input", obCheckProfile);
  $("#obDeptSelect").addEventListener("change", obCheckProfile);
  $$("#obGradeRow .choice").forEach((btn) => btn.addEventListener("click", () => {
    obState.gradeYear = btn.dataset.obGrade;
    $$("#obGradeRow .choice").forEach((x) => {
      const on = x === btn;
      x.classList.toggle("active", on);
      x.setAttribute("aria-checked", on ? "true" : "false");
    });
    obCheckProfile();
  }));
  $("#obProfileNext").addEventListener("click", () => {
    if (!obCheckProfile()) return;
    obState.nick = $("#obNickInput").value.trim();
    obState.dept = $("#obDeptSelect").value;
    obShow("interests");
  });

  $("#obInterestNext").addEventListener("click", obFinish);
  $("#obInterestSkip").addEventListener("click", () => { obState.interests = []; obFinish(); });
  $("#obHomeBtn").addEventListener("click", () => {
    hideOnboarding(); switchTab("market");
    toast(`${actor.nickname}님, 환영해요`);
  });

  /* 첫 방문(온보딩 미완료 + 둘러보기 선택 안 함)이면 온보딩부터 보여준다 */
  if (!actor.onboarded && !actor.guest) showOnboarding();
}

/* ---------- 탭 / 이벤트 ---------- */
function switchTab(tab) {
  currentTab = tab;
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + tab));
  $$(".nav-btn, .dnav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("#hero").classList.toggle("hidden", tab !== "market" || Boolean(query));
  $("#modeLabel").classList.toggle("hidden", tab !== "market");
  window.scrollTo({ top: 0 });
}
function bindChoiceRow(containerId, key, onChange) {
  const box = document.getElementById(containerId);
  if (!box) return;
  $$(".choice", box).forEach((b) => b.addEventListener("click", () => {
    sellChoice[key] = b.dataset.value;
    $$(".choice", box).forEach((x) => {
      x.classList.toggle("active", x === b);
      x.setAttribute("aria-checked", x === b ? "true" : "false");
    });
    if (onChange) onChange();
  }));
}
function updateSellProgress() {
  const f = $("#sellForm");
  const required = ["course", "title", "edition", "price"];
  const filled = required.filter((n) => String(fieldOf(f, n).value).trim()).length;
  $("#sellProgress").textContent = `필수 ${filled}/${required.length} 입력`;
  const price = Number(fieldOf(f, "price").value) || 0;
  const list = Number(fieldOf(f, "listPrice").value) || 0;
  const preview = $("#pricePreview");
  if (price && list > price) preview.textContent = `정가 대비 ${Math.round((1 - price / list) * 100)}% 할인으로 표시돼요`;
  else if (price) preview.textContent = `${won(price)}에 올려요`;
  else preview.textContent = "";
}
function initEvents() {
  $$(".nav-btn, .dnav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  $("#brandHome").addEventListener("click", (e) => { e.preventDefault(); switchTab("market"); });
  $("#sellCta").addEventListener("click", () => switchTab("sell"));
  $("#howBtn").addEventListener("click", openHow);
  $$(".segment-btn[data-category]").forEach((b) => b.addEventListener("click", () => {
    category = b.dataset.category;
    $$(".segment-btn[data-category]").forEach((x) => {
      x.classList.toggle("active", x === b);
      x.setAttribute("aria-selected", x === b ? "true" : "false");
    });
    renderMarket();
  }));
  $$("#tradeSegment .segment-btn").forEach((b) => b.addEventListener("click", () => {
    tradeFilter = b.dataset.tradeFilter;
    $$("#tradeSegment .segment-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderTrades();
  }));
  $$("#sortRow .chip[data-sort]").forEach((b) => b.addEventListener("click", () => {
    sortBy = b.dataset.sort;
    $$("#sortRow .chip[data-sort]").forEach((x) => x.classList.toggle("active", x === b));
    renderMarket();
  }));
  $("#quickRow").innerHTML = QUICK_COURSES.map((c) =>
    `<button class="quick-chip" data-quick="${esc(c)}" type="button">${esc(c)}</button>`).join("");
  $$("[data-quick]").forEach((b) => b.addEventListener("click", () => {
    query = b.dataset.quick;
    $("#searchInput").value = query;
    $("#clearSearchBtn").classList.remove("hidden");
    switchTab("market"); renderMarket();
  }));
  $("#searchInput").addEventListener("input", (e) => {
    query = e.target.value.trim();
    $("#clearSearchBtn").classList.toggle("hidden", !query);
    if (currentTab !== "market") switchTab("market");
    renderMarket();
  });
  $("#clearSearchBtn").addEventListener("click", () => {
    query = ""; $("#searchInput").value = ""; $("#clearSearchBtn").classList.add("hidden");
    renderMarket(); $("#searchInput").focus();
  });
  $("#refreshBtn").addEventListener("click", () => refresh(false));
  $("#profileBtn").addEventListener("click", openProfile);
  $("#newWantBtn").addEventListener("click", () => openWantForm());

  document.addEventListener("click", (e) => {
    const fav = e.target.closest("[data-fav]");
    if (fav) {
      e.stopPropagation();
      const id = fav.dataset.fav;
      if (favorites.has(id)) { favorites.delete(id); toast("찜을 해제했어요"); }
      else { favorites.add(id); toast("찜했어요"); }
      localStorage.setItem("bbm_favs", JSON.stringify([...favorites]));
      renderAll();
      if (!$("#overlay").classList.contains("hidden") && $("#sheetTitle").textContent === "매물 상세") openListing(id);
      return;
    }
    const buy = e.target.closest("[data-buy]");
    if (buy) return openBuyForm(buy.dataset.buy);
    const trade = e.target.closest("[data-open-trade]");
    if (trade) return openTrade(trade.dataset.openTrade);
    if (e.target.closest("[data-go-trades]")) { closeSheet(); return switchTab("trades"); }
    if (e.target.closest("[data-go-sell]")) return switchTab("sell");
    if (e.target.closest("[data-want-from-search]")) return openWantForm({ course: query, title: query });
    const wantSell = e.target.closest("[data-want-sell]");
    if (wantSell) {
      const w = wants.find((x) => x.id === wantSell.dataset.wantSell);
      switchTab("sell");
      if (w) {
        const f = $("#sellForm");
        fieldOf(f, "course").value = w.course; fieldOf(f, "title").value = w.title;
        if (w.max_price) fieldOf(f, "price").value = w.max_price;
        updateSellProgress();
      }
      toast("구해요 책 정보를 채워뒀어요");
      return;
    }
    const card = e.target.closest("[data-open-listing]");
    if (card) openListing(card.dataset.openListing);
  });

  /* 책 팔기 폼 */
  $("#conditionChecks").innerHTML = CONDITIONS.map((c) =>
    `<label class="check-pill"><input type="checkbox" name="conditions" value="${esc(c)}" /><span>${esc(c)}</span></label>`).join("");
  $("#placeChoices").innerHTML = PLACES.map((p, i) =>
    `<button class="choice ${i === 0 ? "active" : ""}" data-value="${esc(p)}" type="button" role="radio" aria-checked="${i === 0}">${esc(p)}</button>`).join("");
  bindChoiceRow("categoryChoices", "category");
  bindChoiceRow("gradeChoices", "grade");
  bindChoiceRow("placeChoices", "place");
  const sellForm = $("#sellForm");
  sellForm.addEventListener("input", updateSellProgress);
  updateSellProgress();

  sellForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!requireOnboarded("책 팔기")) return;
    const required = ["course", "title", "edition", "price"];
    const missing = required.filter((n) => !String(fieldOf(sellForm, n).value).trim());
    required.forEach((n) => fieldOf(sellForm, n).classList.toggle("invalid", missing.includes(n)));
    if (missing.length) {
      toast("필수 항목을 채워주세요");
      fieldOf(sellForm, missing[0]).focus();
      fieldOf(sellForm, missing[0]).scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const btn = $("#sellSubmit");
    setBusy(btn, true, "올리는 중…");
    const fd = new FormData(sellForm);
    try {
      let photoUrl = "";
      const photoFile = fd.get("photo");
      if (photoFile && photoFile.size) {
        if (photoFile.size > 900000) { toast("사진이 너무 커요. 작은 사진으로 올려주세요"); return; }
        photoUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(photoFile); });
      }
      const row = await dbInsert("listings", {
        category: sellChoice.category, course: String(fd.get("course")).trim(),
        title: String(fd.get("title")).trim(), edition: String(fd.get("edition")).trim(),
        grade: sellChoice.grade, conditions: fd.getAll("conditions").map(String),
        description: String(fd.get("description") || "").trim(),
        price: Number(fd.get("price")) || 0, list_price: Number(fd.get("listPrice")) || null,
        place: sellChoice.place, seller_id: actor.id, seller_nickname: actor.nickname,
        seller_verified: actor.verified, seller_rating: null, status: "available",
        ...(useSupabase ? {} : { seller_dept: actor.dept, seller_grade: actor.gradeYear }),
        /* schema.sql에 사진 컬럼이 없어 Supabase 모드에서는 보내지 않는다 (데모 모드에서만 저장) */
        ...(useSupabase || !photoUrl ? {} : { photo_url: photoUrl }),
      });
      if (useSupabase) listings.unshift(row);
      sellForm.reset();
      updateSellProgress();
      toast("매물을 올렸어요");
      switchTab("market"); await refresh(true);
    } catch (err) {
      console.error(err);
      toast("등록에 실패했어요. Supabase 설정을 확인해주세요");
    } finally { setBusy(btn, false); }
  });

  if (useSupabase) {
    setInterval(async () => {
      if ($("#overlay").classList.contains("hidden")) { await loadAll().catch(() => {}); renderAll(); }
    }, 20000);
  }
}

(async function init() {
  initEvents();
  initOnboarding();
  renderProfileBtn();
  $("#listingList").innerHTML = `<p class="small-text" style="padding:24px 4px">매물을 불러오는 중…</p>`;
  await refresh(true);
})();
