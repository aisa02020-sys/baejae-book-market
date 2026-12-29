"use strict";
/* 배재북장 — 배재대 전공책 장터
   정적 사이트 + Supabase (미설정 시 localStorage 데모 모드)
   기획: docs/PLAN.md / 디자인: docs/DESIGN.md */

const CONDITIONS = ["깨끗함", "필기 있음", "한두 페이지 필기", "밑줄 있음", "형광펜 있음", "페이지 찍힘", "물자국/자국 있음", "표지 사용감", "부록 있음", "부록 없음"];
/* AI 가격 추천: 정가 대비 상태 등급별 시작 비율(%) + 상태 항목별 가감(%p) */
const GRADE_RATIO = { "최상": 70, "상": 60, "중": 50, "하": 40 };
const CONDITION_DELTA = {
  "깨끗함": 3, "필기 있음": -10, "한두 페이지 필기": -3, "밑줄 있음": -5, "형광펜 있음": -5,
  "페이지 찍힘": -5, "물자국/자국 있음": -10, "표지 사용감": -5, "부록 있음": 2, "부록 없음": -5,
};
const PLACES = ["백산관 1층 로비", "21세기관 1층 로비", "정문 안내소 옆", "생활관(파이텔) 로비"];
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

/* 배재대학교 학과 (단과대별, 2026년 공공데이터 기준 주요 모집단위 + 직접 입력 허용) */
const DEPARTMENTS = [
  ["인문사회대학", ["국어국문한국어교육학과","일본학과","경찰법학부","행정학과","심리상담학과","유아교육과","기독교사회복지학과","중국학과","복지신학과","가정교육과"]],
  ["경영대학", ["경영학과","관광경영학과","글로벌비즈니스학과","항공서비스학과","호텔항공경영학과","IT경영정보학과","무역물류학과","전자상거래학과"]],
  ["생명보건대학", ["간호학과","보건의료복지학과","생명공학과","식품영양학과","외식조리학과","원예산림학과","바이오의약학부","실버보건학과","운동재활복지학과"]],
  ["AI·SW창의융합대학", ["컴퓨터공학과","소프트웨어공학부","게임공학과","정보보안학과","전기전자공학과","드론로봇공학과","스마트배터리학과","철도건설공학과","전자공학과","정보통신공학과"]],
  ["문화예술대학", ["건축학과","실내건축학과","조경학과","아트앤웹툰학부","디자인학부","광고사진영상학과","미디어콘텐츠학과","공연예술학과","뷰티케어학과","의류패션학과","레저스포츠학부","실용음악과"]],
  ["아펜젤러공유대학", ["자율전공학부","평생교육융합학부","글로벌융합학부"]],
  ["기타", ["기타 학과"]],
];
const ALL_DEPTS = DEPARTMENTS.flatMap(([, list]) => list);
const DEADLINE_HOURS = { requested: 24, accepted: 12, dropped: 48 };
function deadlineOf(r) {
  if (!r || !DEADLINE_HOURS[r.status]) return null;
  const base = r.status === "requested" ? r.created_at
    : r.status === "accepted" ? (r.accepted_at || r.updated_at || r.created_at)
    : (r.dropped_at || r.updated_at || r.created_at);
  const t = new Date(base).getTime();
  return isNaN(t) ? null : new Date(t + DEADLINE_HOURS[r.status] * 3600e3);
}
function deadlineLabel(r) {
  const d = deadlineOf(r); if (!d) return "";
  const what = r.status === "requested" ? "수락 기한" : r.status === "accepted" ? "이체 기한" : "수령 기한";
  const left = d.getTime() - Date.now();
  const when = d.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (left <= 0) return `${what} 지남 (${when})`;
  const h = Math.floor(left / 3600e3), m = Math.floor((left % 3600e3) / 60e3);
  return `${what} ${when}까지 · ${h ? h + "시간 " : ""}${m}분 남음`;
}
/* 사이트 내 알림 */
let notifications = [];
try { notifications = JSON.parse(localStorage.getItem("bbm_notifications") || "[]"); } catch (_) {}
function saveNotifications() { localStorage.setItem("bbm_notifications", JSON.stringify(notifications.slice(0, 50))); }
function notify(title, body, requestId) {
  notifications.unshift({ id: uid(), title, body, request_id: requestId || null, read: false, created_at: nowIso() });
  saveNotifications(); renderNotifyBadge();
}
/* 연결 모드: 상대의 사이트 내 알림 목록에 넣기 */
async function queueNotification(userId, title, body, requestId) {
  if (!useSupabase || !userId || userId === actor.id) return;
  try {
    await sb.from("notifications").insert({
      user_id: userId, title, body, request_id: requestId || null,
    });
  } catch (e) { console.error(e); }
}
function renderNotifyBadge() {
  const n = notifications.filter((x) => !x.read).length;
  const badge = document.getElementById("notifyBadge");
  if (badge) { badge.textContent = n; badge.classList.toggle("hidden", n === 0); }
}
/* 신고·후기 (연습 모드 저장, 연결 모드에서는 reports/reviews 테이블) */
let reports = [];
try { reports = JSON.parse(localStorage.getItem("bbm_reports") || "[]"); } catch (_) {}
function saveReports() { localStorage.setItem("bbm_reports", JSON.stringify(reports)); }
/* 사진 자동 압축: 긴 변 1200px, JPEG 품질 0.78 */
async function compressPhoto(file) {
  if (!file || !file.size) return "";
  const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
    const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 500000) return dataUrl;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch (_) { return dataUrl; }
}


const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => Number(n || 0).toLocaleString("ko-KR") + "원";
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
const nowIso = () => new Date().toISOString();
const fieldOf = (form, name) => form.elements.namedItem(name);

/* ---------- 사용자 프로필 (온보딩에서 입력, localStorage 저장) ----------
   이메일은 받지 않는다. 닉네임·학과·학년만 적고 전화번호는 선택이며,
   전화번호는 거래방에서만 상대에게 보여준다 (매물 카드/상세 비공개).
   email은 예전 저장값 호환용으로만 남겨 둔다. */
const ACTOR_DEFAULTS = {
  nickname: "", email: "", phone: "",
  dept: "", gradeYear: "", interests: [],
  onboarded: false, guest: false,
};
function loadActor() {
  try {
    const saved = JSON.parse(localStorage.getItem("bbm_actor") || "null");
    if (saved && saved.id) { const { verified, ...rest } = saved; return { ...ACTOR_DEFAULTS, ...rest, interests: Array.isArray(saved.interests) ? saved.interests : [] }; }
  } catch (_) {}
  const actor = { id: uid(), ...ACTOR_DEFAULTS, nickname: "배재학생" + Math.floor(100 + Math.random() * 900) };
  localStorage.setItem("bbm_actor", JSON.stringify(actor));
  return actor;
}
let actor = loadActor();
function saveActor() { localStorage.setItem("bbm_actor", JSON.stringify(actor)); }
/* 거래 상대에게 보이는 한 줄: "식품영양학과 3학년" (실명은 안 보임) */
function profileMeta(a = actor) {
  return [a.dept, a.gradeYear].filter(Boolean).join(" ");
}
/* 가벼운 형식 검증: 전화번호는 숫자 10~11자리 */
const phoneDigits = (v) => String(v || "").replace(/\D/g, "");
const validPhone = (v) => /^\d{10,11}$/.test(phoneDigits(v));
function formatPhone(v) {
  const d = phoneDigits(v).slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return d.slice(0, 3) + "-" + d.slice(3);
  return d.slice(0, 3) + "-" + d.slice(3, d.length - 4) + "-" + d.slice(d.length - 4);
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
/* 신뢰 표시 집계용: 완료된 거래와 후기 (판매자별 거래 횟수·후기 요약 계산) */
let completedTrades = [], allReviews = [];
let favorites = new Set(JSON.parse(localStorage.getItem("bbm_favs") || "[]"));
let category = "all", sortBy = "latest", query = "", currentTab = "market", tradeFilter = "all";
let openRequestId = null;
const sellChoice = { category: "전공", grade: "상", place: PLACES[0] };

function seedDemo() {
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const mk = (course, title, edition, grade, cond, price, listPrice, cat, seller, rating, h, dept, gradeYear) => ({
    id: uid(), category: cat, course, title, edition, grade, conditions: cond,
    description: "", price, list_price: listPrice, place: PLACES[0],
    seller_id: "demo-" + seller, seller_nickname: seller, seller_rating: rating,
    seller_dept: dept || "", seller_grade: gradeYear || "", is_example: true, seller_trade_count: 3 + Math.floor(rating),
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
      { id: uid(), course: "식품미생물학", title: "식품미생물학", max_price: 15000, note: "깨끗한 거면 바로 살게요", buyer_id: "demo-w1", buyer_nickname: "새내기", is_example: true, created_at: hoursAgo(3) },
      { id: uid(), course: "영양교육", title: "영양교육 및 상담", max_price: 12000, note: "판수 상관없어요", buyer_id: "demo-w2", buyer_nickname: "영양이", is_example: true, created_at: hoursAgo(28) },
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
    const [l, w, r, done, rev] = await Promise.all([
      sb.from("listings").select("*").order("created_at", { ascending: false }),
      sb.from("wants").select("*").order("created_at", { ascending: false }),
      sb.from("requests").select("*").or(`buyer_id.eq.${actor.id},seller_id.eq.${actor.id}`).order("created_at", { ascending: false }),
      sb.from("requests").select("id,seller_id,status").eq("status", "completed"),
      sb.from("reviews").select("id,seller_id,rating,body,created_at").order("created_at", { ascending: false }),
    ]);
    if (l.error) throw l.error;
    listings = l.data || []; wants = w.data || []; requests = r.data || [];
    completedTrades = done.error ? [] : (done.data || []);
    allReviews = rev.error ? [] : (rev.data || []);
    if (requests.length) {
      const m = await sb.from("messages").select("*").in("request_id", requests.map((x) => x.id)).order("created_at", { ascending: true });
      messages = m.data || [];
    } else messages = [];
    const fav = await sb.from("favorites").select("listing_id").eq("user_id", actor.id);
    if (!fav.error && fav.data) favorites = new Set(fav.data.map((x) => x.listing_id));
  } else {
    const demo = loadDemo();
    listings = demo.listings; wants = demo.wants; requests = demo.requests; messages = demo.messages;
    completedTrades = requests.filter((x) => x.status === "completed");
    allReviews = requests.filter((x) => x.review_rating)
      .map((x) => ({ id: x.id, seller_id: x.seller_id, rating: x.review_rating, body: x.review_text || "", created_at: x.created_at }));
  }
}

async function dbInsert(table, row) {
  if (useSupabase) {
    const { data, error } = await sb.from(table).insert(row).select().single();
    if (error) throw error;
    return data;
  }
  const local = { ...row, id: row.id || uid(), created_at: row.created_at || nowIso() };
  const arr = ({ listings, wants, requests, messages })[table];
  if (arr) arr.unshift(local);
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
  const arr = ({ listings, wants, requests, messages })[table] || [];
  const idx = arr.findIndex((x) => x.id === id);
  if (idx >= 0) arr[idx] = { ...arr[idx], ...patch };
  saveDemo();
  return arr[idx];
}
/* 기한 지난 거래 자동 취소 (돈이 오가기 전 단계만. 수령 기한 초과는 문제 알리기로 유도) */
async function expireOverdue() {
  for (const r of [...requests]) {
    if (!["requested", "accepted"].includes(r.status)) continue;
    const d = deadlineOf(r);
    if (d && d.getTime() < Date.now()) {
      try {
        await dbUpdate("requests", r.id, { status: "cancelled" });
        r.status = "cancelled";
        if (r.listing_id) await dbUpdate("listings", r.listing_id, { status: "available" });
        await addMessage(r.id, "기한이 지나 거래가 자동으로 취소됐어요. 매물은 다시 판매 중이에요", true).catch(() => {});
        notify("거래가 자동 취소됐어요", `${r.listing_title || "책"} 거래 기한이 지났어요`, r.id);
      } catch (e) { console.error(e); }
    }
  }
}
async function refresh(silent) {
  try { await loadAll(); await expireOverdue(); renderAll(); if (!silent) toast("새로고침했어요"); }
  catch (e) { console.error(e); toast("불러오기에 실패했어요. 잠시 뒤 다시 시도해주세요"); }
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
      ${sheet ? "" : `<span class="cover-sub">${l.edition ? esc(l.edition) + " · " : ""}상태 ${esc(l.grade || "-")}</span>`}
      <span class="cover-foot"><span>배재북장</span><span class="cover-seal">중고</span></span>
    </div>`;
}
function gradeBadge(l) {
  const cls = l.grade === "최상" || l.grade === "상" ? "g-a" : l.grade === "하" ? "g-c" : "";
  return `<span class="grade-badge ${cls}">${esc(l.grade || "-")} 등급</span>`;
}
function editionLabel(l) {
  return (l.edition || "").trim() || "판수 미표기";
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
/* 신뢰 표시: 이름 대신 학과·학년, 실제 완료 거래 수와 후기 요약.
   예시 매물은 예시임이 먼저 드러나게 하고, 거래·후기는 실제 데이터가 없으면 0회/없음으로 솔직하게 쓴다. */
function sellerIdentity(l) {
  if (l.is_example) return "예시 판매자";
  const meta = sellerMetaOf(l);
  if (meta) return meta;
  const nick = (l.seller_nickname || "").trim();
  return nick && nick !== "익명" ? nick : "배재대 학생";
}
function sellerReviewsOf(l) {
  return allReviews.filter((r) => r.seller_id === l.seller_id && r.rating);
}
function sellerTradeCount(l) {
  const seen = new Set(); let n = 0;
  for (const r of [...completedTrades, ...requests]) {
    if (r.seller_id === l.seller_id && r.status === "completed" && !seen.has(r.id)) { seen.add(r.id); n++; }
  }
  return n || (l.is_example ? (l.seller_trade_count || 0) : 0);
}
function sellerReviewLabel(l) {
  const revs = sellerReviewsOf(l);
  if (revs.length) {
    const avg = revs.reduce((s, r) => s + Number(r.rating), 0) / revs.length;
    return `후기 ★ ${avg.toFixed(1)} (${revs.length}개)`;
  }
  if (l.is_example && l.seller_rating) return `후기 ★ ${Number(l.seller_rating).toFixed(1)}`;
  return "후기 없음";
}
function sellerTrustLine(l) {
  const parts = [sellerIdentity(l)];
  const meta = sellerMetaOf(l);
  if (l.is_example && meta) parts.push(meta);
  parts.push(`거래 ${sellerTradeCount(l)}회`, sellerReviewLabel(l));
  return parts.join(" · ");
}
function photoTag(l) {
  return l.photo_url ? `<span class="tag good photo-tag">실물 사진 있음</span>` : "";
}
function listingCard(l) {
  const pct = discountPct(l);
  const fav = favorites.has(l.id);
  const sold = l.status !== "available";
  return `<article class="listing-card ${sold ? "sold-dim" : ""}" data-open-listing="${l.id}" role="button" tabindex="0" aria-label="${esc(l.course)} ${esc(l.title)} ${won(l.price)}">
    <div class="cover-wrap">
      ${coverHTML(l, false)}
      ${l.is_example ? `<span class="example-badge">예시 매물</span>` : ""}
      ${sold ? `<span class="sold-badge">${l.status === "sold" ? "판매완료" : "예약중"}</span>` : pct ? `<span class="off-badge">${pct}% 할인</span>` : ""}
      <button class="fav-btn ${fav ? "on" : ""}" data-fav="${l.id}" type="button" aria-label="${fav ? "찜 해제" : "찜하기"}">${fav ? "♥" : "♡"}</button>
    </div>
    <div class="listing-info">
      <div class="course-label">${esc(l.course)} · ${esc(l.category)}</div>
      <div class="listing-title">${esc(l.title)}</div>
      <div class="meta-line">${esc(editionLabel(l))} · ${timeLabel(l.created_at)} 등록</div>
      <div class="price-row">
        <span class="price">${won(l.price)}</span>
        ${l.list_price ? `<span class="list-price">${won(l.list_price)}</span>` : ""}
        ${pct ? `<span class="discount">${pct}%</span>` : ""}
      </div>
      <div class="tag-row">${gradeBadge(l)}${photoTag(l)}${conditionTags(l)}</div>
      <div class="seller-line"><span>판매자 ${esc(sellerTrustLine(l))}</span></div>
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
  const sorted = [...arr].sort(by[sortBy] || by.latest);
  if (actor.interests.length && !query) {
    const hit = (l) => actor.interests.some((i) => l.course.includes(i) || l.title.includes(i) || (l.seller_dept || "") === i);
    sorted.sort((a, b) => Number(hit(b)) - Number(hit(a)));
  }
  return sorted;
}
function renderMarket() {
  const arr = visibleListings();
  $("#listingList").innerHTML = arr.map(listingCard).join("");
  const empty = $("#emptyMarket");
  empty.classList.toggle("hidden", arr.length > 0);
  if (!arr.length && query) {
    empty.innerHTML = `<div class="want-alert-card">
      <p class="empty-title">'${esc(query)}' 매물이 아직 없어요</p>
      <p class="want-alert-lead">이 책 올라오면 알림 받을래요?</p>
      <p>구해요에 올려두고 폰 알림을 켜면, 같은 책이 올라오는 순간 바로 알려드려요. 매일 들어와서 확인할 필요가 없어요.</p>
      <button class="primary-btn full want-alert-btn" data-want-from-search type="button">🔔 올라오면 알림 받기</button>
      <p class="small-text">전화번호는 필요 없어요. 닉네임·학과·학년만으로 시작해요.</p>
    </div>`;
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
    <span class="status-pill wait">구해요</span>${w.is_example ? ' <span class="status-pill muted">예시 글</span>' : ""}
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
      ${deadlineLabel(r) ? `<p class="meta-line">⏰ ${esc(deadlineLabel(r))}</p>` : ""}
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
  $("#profileBtn").textContent = actor.onboarded ? actor.nickname : "게스트 · 시작하기";
  const sellLine = $("#sellSellerLine");
  if (sellLine) {
    sellLine.innerHTML = actor.onboarded
      ? `<span>판매자로 표시돼요:</span><strong>${esc(actor.nickname)}</strong>${profileMeta() ? `<span>· ${esc(profileMeta())}</span>` : ""}`
      : `<span>게스트로 둘러보는 중이에요. 매물을 올리려면 프로필부터 만들어주세요.</span>`;
  }
  const mode = $("#modeLabel");
  mode.textContent = useSupabase
    ? "● 친구들과 매물이 공유되고 있어요"
    : "○ 연습 모드 — 이 기기에서만 보여요. 친구와 공유하려면 연결이 필요해요";
  mode.classList.toggle("live", useSupabase);
}
function renderPick() {
  const el = document.getElementById("pickList");
  if (!el) return;
  const picks = listings.filter((l) => l.status === "available")
    .sort((a, b) => (discountPct(b) + (b.grade === "최상" ? 20 : b.grade === "상" ? 10 : 0)) - (discountPct(a) + (a.grade === "최상" ? 20 : a.grade === "상" ? 10 : 0)))
    .slice(0, 3);
  el.innerHTML = picks.map((l) => `<button class="pick-item" data-open-listing="${l.id}" type="button">
      <span class="pick-course">${esc(l.course)}${l.is_example ? " · 예시" : ""}</span>
      <strong>${esc(l.title)}</strong>
      <span>${won(l.price)}${discountPct(l) ? " · " + discountPct(l) + "% 할인" : ""} · 상태 ${esc(l.grade || "-")}</span>
    </button>`).join("");
}
function renderInterestBar() {
  const el = document.getElementById("interestBar");
  if (!el) return;
  const options = [...new Set([actor.dept, ...QUICK_COURSES, "식품영양학과", "외식조리학과", "경영학과", "간호학과"].filter(Boolean))];
  el.innerHTML = `<div class="interest-head"><strong>내 관심 학과·강의</strong><span>${actor.interests.length ? "관심 매물을 먼저 보여줘요" : "고르면 관심 매물을 홈에서 먼저 보여줘요"}</span></div>
    <div class="interest-chips">${options.map((o) => `<button class="ob-chip ${actor.interests.includes(o) ? "active" : ""}" data-interest="${esc(o)}" type="button" aria-pressed="${actor.interests.includes(o)}">${esc(o)}</button>`).join("")}</div>`;
}
function renderQuickRow() {
  const el = document.getElementById("quickRow");
  if (!el) return;
  const courses = [...new Set(listings.filter((l) => l.status === "available").map((l) => l.course).filter(Boolean))].slice(0, 6);
  const chips = courses.length ? courses : QUICK_COURSES;
  el.innerHTML = chips.map((c) => `<button class="quick-chip" data-quick="${esc(c)}" type="button">${esc(c)}</button>`).join("");
}
function renderAll() { renderQuickRow(); renderMarket(); renderWants(); renderTrades(); renderFavorites(); renderProfileBtn(); renderPick(); renderInterestBar(); renderNotifyBadge(); renderScanResults(); renderSellScanResults(); }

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
        <div class="step done"><div class="step-dot">1</div><div class="step-body"><strong>강의명으로 검색</strong><p>상태 체크를 확인하세요. 판수가 적혀 있으면 수업 판수와 같은지도 봐주세요.</p></div></div>
        <div class="step done"><div class="step-dot">2</div><div class="step-body"><strong>구매 신청 · 가격 제안</strong><p>판매자가 수락하면 거래방이 열려요.</p></div></div>
        <div class="step done"><div class="step-dot">3</div><div class="step-body"><strong>거래방에서 계좌 확인 · 직접 이체</strong><p>계좌는 수락된 거래방에서만 안내돼요. 판매자 학과·학년과 후기를 확인하고 이체하세요.</p></div></div>
        <div class="step done"><div class="step-dot">4</div><div class="step-body"><strong>지정 장소에서 가져가기</strong><p>판매자가 이체를 확인하고 책을 놔두면 사진과 위치를 보고 찾아가세요.</p></div></div>
        <div class="step done"><div class="step-dot">5</div><div class="step-body"><strong>수령 확인 · 후기</strong><p>책이 없거나 상태가 다르면 문제 알리기로 거래를 중단하고 채팅으로 협의하세요.</p></div></div>
      </div>
    </div>
    <div class="info-card"><h3>판매자</h3>
      <p class="small-text" style="font-size:14.5px">매물을 올리고 신청을 수락한 뒤, 거래방에서만 계좌를 안내하세요. 이체가 확인되면 지정 장소에 책을 놔두고 사진을 찍어 올리면 끝이에요. 구매자가 수령을 확인하면 후기가 남아요.</p>
    </div>
    <div class="notice warn"><strong>안전 수칙:</strong> 계좌는 거래방 밖(매물 설명·외부 메신저)에 공개하지 마세요. 사람이 다니고 CCTV가 있는 장소를 고르고, 책에 상대 닉네임 메모를 붙이면 찾기 쉬워요. 놔둔 사진은 분쟁 시 증거가 돼요. 전화번호는 거래방에서만 상대에게 보이니, 매물 설명에 적지 마세요.</div>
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
  const sellerReviews = sellerReviewsOf(l);
  openSheet("매물 상세", `<div class="detail">
    ${l.is_example ? `<div class="notice warn"><strong>예시 매물이에요.</strong> 화면을 보여주기 위한 샘플이라 실제로 살 수 있는 책이 아니에요. 구매 신청을 누르면 거래 흐름만 체험할 수 있어요.</div>` : ""}
    ${l.photo_url ? `<p class="meta-line">판매자가 직접 찍은 실물 사진이 먼저 보여요.</p>` : `<p class="meta-line">아직 실물 사진이 없어 출판사 표지 이미지를 보여줘요. 상태는 아래 체크를 확인하세요.</p>`}
    <div class="sheet-top">
      <div class="sheet-cover">${coverHTML(l, true)}</div>
      <div class="detail-head">
        <div class="course-label">${esc(l.course)} · ${esc(l.category)}</div>
        <h2>${esc(l.title)}</h2>
        <p class="meta-line">${esc(editionLabel(l))} · 상태 ${esc(l.grade || "-")}</p>
        <p class="meta-line">${timeLabel(l.created_at)} 등록 · 희망 장소 ${esc(l.place || "협의")}</p>
        <div class="detail-price"><span class="price">${won(l.price)}</span>
          ${l.list_price ? `<span class="list-price">${won(l.list_price)}</span>` : ""}
          ${pct ? `<span class="discount">${pct}% 할인</span>` : ""}</div>
      </div>
    </div>
    <div class="tag-row">${gradeBadge(l)}${photoTag(l)}${conditionTags(l)}</div>
    ${l.description ? `<div class="info-card"><h3>판매자 설명</h3><p class="small-text" style="font-size:14.5px;color:var(--text)">“${esc(l.description)}”</p></div>` : ""}
    <div class="info-card"><h3>책 정보</h3>
      <div class="info-row"><span>판수</span><strong>${esc(editionLabel(l))}</strong></div>
      <div class="info-row"><span>상태 등급</span><strong>${esc(l.grade || "-")}</strong></div>
      ${l.publisher ? `<div class="info-row"><span>출판사</span><strong>${esc(l.publisher)}</strong></div>` : ""}
      <div class="info-row"><span>정가</span><strong>${l.list_price ? won(l.list_price) : "-"}</strong></div>
      ${avg ? `<div class="info-row"><span>같은 강의 평균가</span><strong>${won(avg)} (${sameCourse.length}권)</strong></div>` : ""}
    </div>
    <div class="notice"><strong>판수 참고:</strong> ${l.edition ? "수업에서 쓰는 판수와 같은지 한 번 확인해보세요. 판이 다르면 과제·페이지가 다를 수 있어요." : "판매자가 판수를 적지 않았어요. 궁금하면 거래방 채팅으로 물어보세요."}</div>
    <div class="info-card"><div class="seller-row">
      <div class="avatar">${esc(sellerIdentity(l).slice(0, 1))}</div>
      <div>
        <strong>${esc(sellerIdentity(l))}</strong>
        <div class="meta-line">${l.is_example && sellerMetaOf(l) ? esc(sellerMetaOf(l)) + " · " : ""}거래 ${sellerTradeCount(l)}회 · ${esc(sellerReviewLabel(l))}${l.photo_url ? " · 실물 사진 있음" : ""}</div>
      </div>
    </div></div>
    ${sellerReviews.length ? `<div class="info-card"><h3>판매자 후기</h3>${sellerReviews.slice(0, 5).map((r) => `<div class="info-row"><span>★ ${esc(r.rating)}</span><strong>${esc(r.body || "후기 내용 없음")}</strong></div>`).join("")}</div>` : ""}
    ${mine ? `<div class="info-card"><h3>내 매물 관리</h3><div class="card-actions">
        <button class="secondary-btn" data-edit-listing="${l.id}" type="button">수정</button>
        <button class="secondary-btn" data-sold-listing="${l.id}" type="button">${l.status === "sold" ? "판매중으로 되돌리기" : "판매완료로 표시"}</button>
        <button class="danger-btn" data-delete-listing="${l.id}" type="button">삭제</button>
      </div></div>`
      : `<div class="card-actions"><button class="danger-btn" data-report-listing="${l.id}" type="button">이 매물 신고하기</button></div>`}
    <div class="notice safe"><strong>안 만나고 거래:</strong> 구매 신청이 수락되면 거래방에서만 판매자 계좌를 안내해요. 직접 이체하고 판매자가 확인하면 지정 장소에 책을 놔두고 사진을 올려요. 플랫폼은 돈을 보관하지 않으니, 판매자 학과·학년과 후기를 확인하고 이체하세요.</div>
  </div>`, `
    <button class="secondary-btn" data-fav="${l.id}" type="button" aria-label="찜">${favorites.has(l.id) ? "♥ 찜" : "♡ 찜"}</button>
    <div class="footer-price"><strong>${won(l.price)}</strong><span>${pct ? pct + "% 할인" : ""}</span></div>
    ${mine ? `<button class="primary-btn" data-go-trades type="button">내 매물 · 거래함</button>`
      : existing ? `<button class="primary-btn" data-open-trade="${existing.id}" type="button">거래방 열기</button>`
      : l.status !== "available" ? `<button class="primary-btn" disabled type="button">${l.status === "sold" ? "판매완료" : "예약중"}</button>`
      : `<button class="primary-btn" data-buy="${l.id}" type="button">${l.is_example ? "예시로 거래 체험하기" : "구매 신청"}</button>`}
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
    <p class="small-text" style="font-size:15px;color:var(--text)"><strong>${esc(l.title)}</strong> · ${esc(l.course)} · ${esc(editionLabel(l))} · 상태 ${esc(l.grade || "-")}</p>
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
        buyer_meta: profileMeta(), seller_meta: sellerMetaOf(l),
        offer_price: Number(fd.get("offerPrice")) || l.price,
        status: "requested", place: l.place || PLACES[0],
      });
      if (useSupabase) requests.unshift(req);
      await addMessage(req.id, `구매 신청이 도착했어요. 제안가 ${won(req.offer_price)}`, true);
      const msg = String(fd.get("message") || "").trim();
      if (msg) await addMessage(req.id, msg, false);
      notify("구매 신청을 보냈어요", `${l.title} · 판매자 수락 기한 24시간`, req.id);
      queueNotification(l.seller_id, "구매 신청이 도착했어요", `${l.title} · 제안가 ${won(req.offer_price)} · 수락 기한 24시간`, req.id);
      window.BBM_PUSH?.notifyServer({ type: "request_created", requestId: req.id });
      toast("구매 신청했어요");
      await refresh(true);
      openTrade(req.id);
      window.BBM_PUSH?.maybePrompt("buy");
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
/* 전화번호는 거래방에서만: 상대 프로필에서 가져와 이 화면에만 표시한다 */
async function loadCounterpartPhone(r, isBuyer) {
  const el = document.getElementById("tradePhoneLine");
  if (!el) return;
  const otherId = isBuyer ? r.seller_id : r.buyer_id;
  const otherName = isBuyer ? r.seller_nickname : r.buyer_nickname;
  let phone = "";
  if (otherId === actor.id) phone = actor.phone || "";
  else if (useSupabase && otherId && !String(otherId).startsWith("demo-")) {
    try {
      const { data } = await sb.from("profiles").select("phone").eq("id", otherId).single();
      phone = data?.phone || "";
    } catch (_) {}
  }
  if (!document.getElementById("tradePhoneLine")) return;
  el.innerHTML = phone
    ? `상대 전화번호 <a href="tel:${esc(phoneDigits(phone))}">${esc(formatPhone(phone))}</a> <span class="small-text">(이 거래방에서만 보여요)</span>`
    : `${esc(otherName || "상대")} 전화번호는 아직 등록되지 않았어요. 거래 채팅으로 연락하세요.`;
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
      ${isBuyer && !r.review_rating ? `<form id="reviewForm"><p class="small-text" style="margin:4px 0 0">판매자는 어땠나요?</p>
        <div class="review-row">${[5, 4, 3, 2, 1].map((n) => `<button data-review-pick="${n}" type="button" aria-label="${n}점">${n}</button>`).join("")}</div>
        <label class="field">후기 내용 <small class="optional">선택</small><input name="reviewText" placeholder="예: 책 상태 설명 그대로였어요" /></label>
        <button class="primary-btn full" type="submit">후기 남기기</button></form>` : ""}
      ${r.review_rating ? `<p class="small-text">후기 ★ ${r.review_rating}점${r.review_text ? " · “" + esc(r.review_text) + "”" : ""}을 남겼어요.</p>` : ""}`;
  } else if (["cancelled", "refunded"].includes(r.status)) {
    actions = `<div class="notice warn" style="margin:0">이 거래는 ${r.status === "cancelled" ? "취소" : "중단되고 직접 환불"}됐어요. 매물은 다시 판매 중으로 돌아갔어요.</div>`;
  }

  const chat = messages.filter((m) => m.request_id === id).map((m) => {
    if (m.is_system) return `<div class="msg system">${esc(m.body)}</div>`;
    const mine = m.sender_id === actor.id;
    const acct = String(m.body).match(/계좌 안내:\s*(\S+)\s+([0-9-]{6,})/);
    return `<div class="msg ${mine ? "mine" : "theirs"}"><div class="msg-meta">${esc(m.sender_nickname)} · ${timeLabel(m.created_at)}</div>${esc(m.body)}${acct ? `<div><button class="copy-btn" data-copy-account="${esc(acct[2])}" type="button">계좌번호 복사</button></div>` : ""}</div>`;
  }).join("") || `<p class="small-text">아직 메시지가 없어요. 책이 없거나 못 찾을 때 여기서 연락하세요.</p>`;

  const pillCls = r.status === "completed" ? "done" : r.status === "disputed" ? "warn"
    : ["cancelled", "refunded"].includes(r.status) ? "muted" : "wait";
  openSheet("거래방", `
    <div>
      <span class="status-pill ${pillCls}">${STATUS_LABEL[r.status] || r.status}</span>
      <h2 style="margin:8px 0 4px;font-size:21px;font-weight:800">${esc(r.listing_title || "책")}</h2>
      <p class="meta-line">${isBuyer ? "구매" : "판매"} / 상대 ${esc(isBuyer ? r.seller_nickname : r.buyer_nickname)}${(isBuyer ? r.seller_meta : r.buyer_meta) ? " · " + esc(isBuyer ? r.seller_meta : r.buyer_meta) : ""}</p>
      <p class="meta-line">내 프로필 ${esc(actor.nickname)}${profileMeta() ? " · " + esc(profileMeta()) : ""}</p>
      <p class="meta-line" id="tradePhoneLine">상대 전화번호를 불러오는 중이에요…</p>
      ${!actor.phone && ["accepted", "paid", "dropped", "disputed"].includes(r.status) ? `
      <form id="tradePhoneForm" class="notice" style="margin:8px 0">
        <p class="small-text" style="margin:0 0 8px"><b>비상 연락용 전화번호 (선택)</b><br>책을 못 찾거나 문제가 생겼을 때만 이 거래방에서 상대에게 보여요. 안 적어도 거래는 그대로 진행돼요.</p>
        <div class="form-grid">
          <label class="field">전화번호<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="예: 010-1234-5678" /></label>
          <button class="secondary-btn" type="submit" style="align-self:end">적어두기</button>
        </div>
      </form>` : ""}
    <p class="meta-line">${won(r.offer_price)} / 지정 장소 ${esc(r.place || "협의")}</p>
      ${deadlineLabel(r) ? `<p class="trade-todo">⏰ ${esc(deadlineLabel(r))}</p>` : ""}
    </div>
    ${r.drop_note || r.drop_time ? `<div class="notice safe"><strong>놔두기 정보:</strong> ${esc(r.place || "")} ${r.drop_time ? "· " + esc(r.drop_time) : ""}${r.drop_note ? "<br>" + esc(r.drop_note) : ""}${r.drop_photo ? `<img class="photo-preview" src="${esc(r.drop_photo)}" alt="놔두기 사진 인증" />` : ""}</div>` : ""}
    <div class="info-card"><h3>거래 진행</h3><div class="steps">${steps}</div>
      <div class="card-actions" style="flex-direction:column;align-items:stretch">${actions}</div>
    </div>
    <div class="info-card"><h3>거래 채팅</h3>
      <p class="small-text" style="margin-top:-4px">전화번호는 이 거래방에서만 상대에게 보여요. 책이 없어지거나 못 찾으면 여기서 바로 말하거나 전화하세요.</p>
      <div class="chat-wrap" id="chatWrap">${chat}</div>
    </div>`,
    `<form id="chatForm" class="chat-input-row">
       <input name="body" placeholder="메시지 입력" autocomplete="off" aria-label="메시지 입력" />
       <button type="submit">보내기</button>
     </form>`);

  const wrap = $("#chatWrap");
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
  loadCounterpartPhone(r, isBuyer);
  const tradePhoneForm = document.getElementById("tradePhoneForm");
  if (tradePhoneForm) tradePhoneForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = formatPhone(String(new FormData(e.target).get("phone") || ""));
    if (!validPhone(v)) { toast("전화번호는 숫자 10~11자리로 적어주세요"); return; }
    actor.phone = v; saveActor(); syncProfile();
    toast("전화번호를 적어뒀어요. 이 거래방에서만 상대에게 보여요");
    openTrade(r.id);
  });

  $("#chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = fieldOf(e.target, "body");
    const body = input.value.trim();
    if (!body) return;
    input.value = "";
    try {
      const savedMsg = await addMessage(id, body, false);
      window.BBM_PUSH?.notifyServer({ type: "message", messageId: savedMsg.id });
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
      const acctMsg = await addMessage(r.id, `계좌 안내: ${bank} ${account} (${holder}) · ${won(r.offer_price)} 이체해주세요`, false);
      window.BBM_PUSH?.notifyServer({ type: "message", messageId: acctMsg.id });
      toast("거래방에 계좌를 안내했어요");
      await refresh(true); openTrade(r.id);
    } catch (err) { console.error(err); toast("계좌 안내에 실패했어요"); setBusy(btn, false); }
  });

  $$("[data-act]", $("#sheetBody")).forEach((btn) => btn.addEventListener("click", () => tradeAction(r, btn)));
  let pickedReview = 5;
  $$("[data-review-pick]", $("#sheetBody")).forEach((btn) => btn.addEventListener("click", () => {
    pickedReview = Number(btn.dataset.reviewPick);
    $$("[data-review-pick]", $("#sheetBody")).forEach((x) => x.classList.toggle("active", x === btn));
  }));
  const reviewForm = $("#reviewForm");
  if (reviewForm) reviewForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = String(new FormData(reviewForm).get("reviewText") || "").trim();
    await dbUpdate("requests", r.id, { review_rating: pickedReview, review_text: text });
    r.review_rating = pickedReview; r.review_text = text;
    if (useSupabase) { try { await sb.from("reviews").insert({ request_id: r.id, listing_id: r.listing_id, reviewer_id: actor.id, seller_id: r.seller_id, rating: pickedReview, body: text }); } catch (_) {} }
    await addMessage(r.id, `구매자가 ★${pickedReview} 후기를 남겼어요${text ? ": " + text : ""}`, true);
    toast("후기를 남겼어요");
    await refresh(true); openTrade(r.id);
  });
}

async function setRequestStatus(r, status, systemMsg, listingStatus) {
  const stamp = status === "accepted" ? { accepted_at: nowIso() } : status === "paid" ? { paid_at: nowIso() }
    : status === "dropped" ? { dropped_at: nowIso() } : status === "completed" ? { completed_at: nowIso() } : {};
  const updated = await dbUpdate("requests", r.id, { status, ...stamp });
  Object.assign(r, stamp);
  notify(STATUS_LABEL[status] || "거래 상태 변경", `${r.listing_title || "책"} · ${deadlineLabel({ ...r, status }) || systemMsg || ""}`, r.id);
  queueNotification(r.buyer_id === actor.id ? r.seller_id : r.buyer_id,
    STATUS_LABEL[status] || "거래 상태 변경", systemMsg || `${r.listing_title || "책"} 거래 상태가 바뀌었어요`, r.id);
  window.BBM_PUSH?.notifyServer({ type: "request_status", requestId: r.id });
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
    <label class="field">놔둘 날짜와 시간 <em class="req">필수</em>
      <input name="dropTime" type="datetime-local" required />
      <small class="field-hint">수령 기한은 놔둔 뒤 48시간이에요.</small>
    </label>
    <label class="field">위치 설명 <small class="optional">선택</small>
      <input name="dropNote" placeholder="예: 로비 의자 옆, 닉네임 메모 붙여뒀어요" />
    </label>
    <label class="field">사진 인증 <em class="req">필수</em>
      <input name="photo" type="file" accept="image/*" required />
      <small class="field-hint">책이 놓인 모습이 보이게 찍어주세요. 분쟁이 생겼을 때 증거가 돼요. 큰 사진은 자동으로 줄여요.</small>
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
    if (!file || !file.size) { toast("놔두기 사진을 올려주세요"); return; }
    if (!fd.get("dropTime")) { toast("놔둘 날짜와 시간을 골라주세요"); return; }
    const photoData = await compressPhoto(file);
    setBusy(btn, true, "저장 중…");
    try {
      const dropAt = new Date(String(fd.get("dropTime")));
      const patch = { status: "dropped", place, dropped_at: nowIso(), drop_time: isNaN(dropAt) ? String(fd.get("dropTime")) : dropAt.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), drop_note: String(fd.get("dropNote") || ""), drop_photo: photoData };
      const updated = await dbUpdate("requests", r.id, patch);
      if (useSupabase && updated) Object.assign(r, updated); else Object.assign(r, patch);
      await addMessage(r.id, `판매자가 이체를 확인하고 ${patch.place}에 책을 놔뒀어요 (${patch.drop_time}). 가져간 뒤 수령 완료를 눌러주세요`, true);
      notify("책을 놔뒀어요", `${patch.place} · 수령 기한 48시간`, r.id);
      queueNotification(r.buyer_id, "책을 놔뒀어요", `${patch.place} · 수령 기한 48시간`, r.id);
      window.BBM_PUSH?.notifyServer({ type: "request_status", requestId: r.id });
      toast("놔두기 완료");
      await refresh(true);
      openTrade(r.id);
    } catch (err) { console.error(err); toast("저장에 실패했어요"); setBusy(btn, false); }
  });
}

/* ---------- 구해요 / 프로필 ---------- */
/* ---------- 책이 없을 때 알림으로 붙잡기 ----------
   빈 검색/스캔 무매칭에서 구해요 등록 + 웹푸시 구독을 한 흐름으로 잇는다.
   온보딩 전이면 이 시트 안에서 닉네임·학과·학년만 최소로 받는다 (전화번호 없음).
   새 매물이 올라오면 판매 등록 시 want_match 푸시가 구해요 작성자에게 간다. */
function openWantAlert(prefill) {
  const needProfile = !actor.onboarded;
  openSheet("올라오면 알림 받기", `<form id="wantAlertForm" class="form-card">
    <div class="want-alert-hero">
      <p class="want-alert-lead">이 책 올라오면<br>알림 받을래요?</p>
      <p>구해요에 올려두고 폰 알림을 켜면, 같은 책이 올라오는 순간 바로 알려드려요.</p>
    </div>
    <label class="field">강의명 <em class="req">필수</em>
      <input name="course" required value="${esc(prefill?.course || "")}" placeholder="예: 식품미생물학" /></label>
    <label class="field">책 제목 <em class="req">필수</em>
      <input name="title" required value="${esc(prefill?.title || "")}" placeholder="예: 식품미생물학" /></label>
    <label class="field">희망 가격 이하(원) <small class="optional">선택</small>
      <input name="maxPrice" type="number" inputmode="numeric" min="0" step="500" placeholder="비우면 가격 상관없이 알려줘요" /></label>
    ${needProfile ? `
    <div class="notice safe" style="margin:0">처음이라 프로필만 최소로 만들게요. <b>전화번호는 필요 없어요.</b></div>
    <label class="field">닉네임 <em class="req">필수</em>
      <input name="nick" required maxlength="10" placeholder="예: 책장지기" autocomplete="off" /></label>
    <div class="form-grid">
      <label class="field">학과 <em class="req">필수</em>
        <select name="dept">${deptOptionsHTML("")}</select></label>
      <label class="field">학년 <em class="req">필수</em>
        <select name="gradeYear"><option value="">학년을 골라주세요</option>${OB_GRADES.map((g) => `<option>${g}</option>`).join("")}</select></label>
    </div>` : ""}
    <button class="primary-btn full want-alert-btn" type="submit">🔔 구해요 올리고 알림 받기</button>
    <p class="small-text">알림은 이 책이 올라올 때만 와요. 아이폰은 홈 화면에 추가한 배재북장에서 켤 수 있어요.</p>
  </form>`);
  $("#wantAlertForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("[type=submit]");
    const fd = new FormData(e.target);
    const course = String(fd.get("course") || "").trim();
    const title = String(fd.get("title") || "").trim();
    if (!course || !title) { toast("강의명과 책 제목을 적어주세요"); return; }
    if (needProfile) {
      const nick = String(fd.get("nick") || "").trim();
      const dept = String(fd.get("dept") || "").trim();
      const gradeYear = String(fd.get("gradeYear") || "").trim();
      if (nick.length < 2 || nick.length > 10) { toast("닉네임은 2~10자로 적어주세요"); return; }
      if (!dept || !gradeYear) { toast("학과와 학년을 골라주세요"); return; }
      actor = { ...actor, nickname: nick, dept, gradeYear, onboarded: true, guest: false };
      saveActor(); syncProfile(); renderAll();
    }
    const dup = wants.some((w) => w.buyer_id === actor.id && !w.is_example
      && normName(w.course) === normName(course) && normName(w.title) === normName(title));
    setBusy(btn, true, "올리는 중…");
    try {
      if (!dup) {
        const row = await dbInsert("wants", {
          course, title,
          max_price: Number(fd.get("maxPrice")) || null, note: "",
          buyer_id: actor.id, buyer_nickname: actor.nickname,
          buyer_meta: profileMeta(),
        });
        if (useSupabase) wants.unshift(row);
      }
      renderWants();
      const st = window.BBM_PUSH?.status();
      if (st === "granted") {
        await window.BBM_PUSH.ensureSubscription();
        openSheet("알림 신청 완료", `<div class="want-alert-done">
          <p class="want-alert-lead">좋아요, 올려뒀어요 🔔</p>
          <p>‘${esc(title)}’이(가) 올라오면 폰으로 바로 알려드릴게요.</p>
          <button class="primary-btn full" data-close-sheet type="button">장터로 돌아가기</button></div>`);
      } else {
        openSheet("알림 신청 완료", `<div class="want-alert-done">
          <p class="want-alert-lead">구해요는 올려뒀어요</p>
          <p>마지막으로 폰 알림만 켜면, ‘${esc(title)}’이(가) 올라오는 순간 바로 알려드려요.</p>
          <button class="primary-btn full want-alert-btn" id="wantAlertPushBtn" type="button">🔔 폰 알림 켜기</button>
          <button class="secondary-btn full" data-close-sheet type="button" style="margin-top:8px">나중에 할게요</button></div>`);
        $("#wantAlertPushBtn").addEventListener("click", async (ev) => {
          setBusy(ev.target, true, "켜는 중…");
          await window.BBM_PUSH?.enable();
          closeSheet();
        });
      }
    } catch (err) { console.error(err); toast("등록에 실패했어요"); setBusy(btn, false); }
  });
}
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
        buyer_meta: profileMeta(),
      });
      if (useSupabase) wants.unshift(row);
      toast("구해요를 올렸어요");
      closeSheet(); switchTab("wants"); await refresh(true);
      window.BBM_PUSH?.maybePrompt("want");
    } catch (err) { console.error(err); toast("등록에 실패했어요"); setBusy(btn, false); }
  });
}
const OB_DEPTS = ALL_DEPTS;
function deptOptionsHTML(selected) {
  return '<option value="">학과를 골라주세요</option>' + DEPARTMENTS.map(([group, list]) =>
    `<optgroup label="${esc(group)}">${list.map((d) => `<option ${selected === d ? "selected" : ""}>${esc(d)}</option>`).join("")}</optgroup>`).join("");
}
const OB_GRADES = ["1학년", "2학년", "3학년", "4학년", "대학원"];
function openProfile() {
  const mine = myRequests();
  const done = mine.filter((r) => r.status === "completed").length;
  const deptOptions = deptOptionsHTML(actor.dept);
  const gradeOptions = ['<option value="">학년을 골라주세요</option>']
    .concat(OB_GRADES.map((g) => `<option ${actor.gradeYear === g ? "selected" : ""}>${esc(g)}</option>`)).join("");
  openSheet("내 정보", `<form id="profileForm" class="form-card">
    <div class="seller-row">
      <div class="avatar">${esc((actor.nickname || "?").slice(0, 1))}</div>
      <div>
        <strong>${esc(actor.onboarded ? actor.nickname : "게스트")}</strong>
        <div class="meta-line">${actor.onboarded
          ? `${profileMeta() ? esc(profileMeta()) + " · " : ""}완료한 거래 ${done}건 · 찜 ${favorites.size}권`
          : "둘러보기 중이에요. 거래하려면 프로필부터 만들어주세요."}</div>
        ${actor.interests.length ? `<div class="meta-line">관심: ${esc(actor.interests.join(", "))}</div>` : ""}
      </div>
    </div>
    ${actor.onboarded ? "" : `<button class="primary-btn full" id="startOnboardingBtn" type="button">프로필 만들고 시작하기</button>`}
    <label class="field">닉네임
      <input name="nickname" required maxlength="20" value="${esc(actor.nickname)}" /></label>
    <div class="form-grid">
      <label class="field">전화번호
        <input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="예: 010-1234-5678" value="${esc(actor.phone ? formatPhone(actor.phone) : "")}" /></label>
    </div>
    <div class="form-grid">
      <label class="field">학과
        <select name="dept">${deptOptions}</select></label>
      <label class="field">학년
        <select name="gradeYear">${gradeOptions}</select></label>
    </div>
    <p class="form-note">닉네임과 학과·학년은 거래 상대에게 보여요. 전화번호는 거래방에서만 상대에게 보여요. 계좌번호는 프로필에 저장하지 않고, 수락된 거래방에서만 안내해요.</p>
    <button class="primary-btn full" type="submit">저장</button>
    <p class="small-text">${useSupabase ? "친구들과 매물이 공유되고 있어요." : "연습 모드예요. 이 기기에서만 보이고 친구와는 아직 공유되지 않아요."}<br>돈은 거래방에서 안내받은 계좌로 직접 이체해요. 플랫폼은 돈을 보관하지 않아요.</p>
  </form>
  ${window.BBM_PUSH ? window.BBM_PUSH.statusHTML() : ""}
  <div class="info-card"><h3>내 매물 관리</h3>
    ${listings.filter((l) => l.seller_id === actor.id).length
      ? listings.filter((l) => l.seller_id === actor.id).map((l) => `<div class="info-row"><span>${esc(l.title)} · ${won(l.price)} · ${l.status === "sold" ? "판매완료" : l.status === "reserved" ? "예약중" : "판매중"}</span><span class="row-btns">
          <button class="mini-btn" data-edit-listing="${l.id}" type="button">수정</button>
          <button class="mini-btn" data-sold-listing="${l.id}" type="button">${l.status === "sold" ? "판매중" : "판매완료"}</button>
          <button class="mini-btn danger" data-delete-listing="${l.id}" type="button">삭제</button></span></div>`).join("")
      : `<p class="small-text">아직 올린 매물이 없어요.</p>`}
  </div>`);
  const startBtn = $("#startOnboardingBtn");
  if (startBtn) startBtn.addEventListener("click", () => { closeSheet(); showOnboarding(); });
  $("#profileForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const phone = formatPhone(String(fd.get("phone") || ""));
    if (phone && !validPhone(phone)) { toast("전화번호는 숫자 10~11자리로 적어주세요"); return; }
    actor.nickname = String(fd.get("nickname")).trim() || actor.nickname;
    /* actor.email은 예전 저장값 호환용이라 건드리지 않는다 */
    actor.phone = phone;
    actor.dept = String(fd.get("dept") || "");
    actor.gradeYear = String(fd.get("gradeYear") || "");
    saveActor(); syncProfile(); renderAll(); toast("저장했어요"); closeSheet();
  });
}


async function syncProfile() {
  if (!useSupabase || !actor.onboarded) return;
  try {
    await sb.from("profiles").upsert({
      id: actor.id, email: actor.email || null, phone: actor.phone, nickname: actor.nickname,
      dept: actor.dept, grade_year: actor.gradeYear, interests: actor.interests,
      updated_at: nowIso(),
    });
  } catch (e) { console.error(e); }
}
function openNotifications() {
  openSheet("알림", (window.BBM_PUSH ? window.BBM_PUSH.statusHTML() : "") + (notifications.length
    ? notifications.map((n) => `<div class="info-card ${n.read ? "" : "unread"}"><strong>${esc(n.title)}</strong>
        <p class="small-text">${esc(n.body || "")}</p><p class="meta-line">${timeLabel(n.created_at)}</p>
        ${n.request_id ? `<div class="card-actions"><button class="secondary-btn" data-open-trade="${n.request_id}" type="button">거래방 열기</button></div>` : ""}</div>`).join("")
    : `<div class="empty"><p class="empty-title">아직 알림이 없어요</p><p>구매 신청, 수락, 계좌 안내, 놔두기 소식이 여기 모여요.</p></div>`));
  notifications.forEach((n) => { n.read = true; });
  saveNotifications(); renderNotifyBadge();
}
/* ---------- 첫 방문 온보딩 ----------
   닉네임·학과·학년을 한 화면에서 받고, 전화번호는 선택 입력이다.
   완료하면 actor.onboarded=true로 저장돼 다음 방문부터 안 뜬다.
   둘러보기(게스트)로 건너뛰면 actor.guest=true로 저장돼 역시 다시 안 뜨고,
   구매 신청/책 팔기/구해요를 누를 때 온보딩이 다시 열린다.
   프로필은 localStorage와 (연결 모드에서) profiles 테이블에 저장된다. */
const OB_ORDER = ["profile"];
const OB_PROGRESS = {
  start: ["시작하기", "", 0],
  profile: ["프로필", "1 / 1", 100],
  interests: ["관심 설정", "", 100], done: ["완료", "", 100],
};
const OB_INTEREST_DEPTS = ["식품영양학과", "외식조리학과", "경영학과", "간호학과", "컴퓨터공학과", "관광경영학과", "행정학과", "심리상담학과"];
const OB_INTEREST_COURSES = ["식품유통론", "영양학개론", "조리원리", "마케팅원론", "해부생리학", "자료구조", "교양 필수", "토익·자격증"];
let obState = { phone: "", nick: "", dept: "", gradeYear: "", interests: [] };
let obScreen = "start";

function requireOnboarded(actionLabel) {
  if (actor.onboarded) return true;
  toast(`${actionLabel} 전에 프로필부터 만들어주세요`);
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
    phone: actor.phone || "",
    nick: actor.onboarded ? actor.nickname : "",
    dept: actor.dept || "", gradeYear: actor.gradeYear || "",
    interests: [...actor.interests],
  };
  $("#obPhoneInput").value = obState.phone ? formatPhone(obState.phone) : "";
  $("#obNickInput").value = obState.nick;
  $("#obDeptSelect").innerHTML = deptOptionsHTML(obState.dept);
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
  obCheckProfile(); obRenderInterests();
  $("#onboarding").classList.remove("hidden");
  document.body.classList.add("ob-open");
  obShow("profile");
}
function hideOnboarding() {
  $("#onboarding").classList.add("hidden");
  document.body.classList.remove("ob-open");
}
function obGuest() {
  actor.guest = true;
  saveActor(); hideOnboarding(); renderAll(); switchTab("market");
  toast("둘러보기 모드예요. 거래할 때 프로필을 만들면 돼요");
}
function obDeptValue() {
  const sel = $("#obDeptSelect").value;
  const custom = document.getElementById("obDeptCustom");
  return sel === "기타 학과" && custom && custom.value.trim() ? custom.value.trim() : sel;
}
function obCheckProfile() {
  const nick = $("#obNickInput").value.trim();
  const dept = obDeptValue();
  $("#obNickCount").textContent = `${nick.length}/10`;
  const nickOk = nick.length >= 2 && nick.length <= 10;
  const nickInput = $("#obNickInput"), nickMsg = $("#obNickMsg");
  nickInput.classList.toggle("invalid", Boolean(nick) && !nickOk);
  nickInput.classList.toggle("valid", nickOk);
  if (!nick) nickMsg.textContent = "";
  else if (nick.length < 2) { nickMsg.textContent = "닉네임은 2자 이상으로 적어주세요."; nickMsg.className = "ob-msg err"; }
  else if (nick.length > 10) { nickMsg.textContent = `닉네임은 10자까지 쓸 수 있어요. ${nick.length - 10}자 줄여주세요.`; nickMsg.className = "ob-msg err"; }
  else { nickMsg.textContent = "✓ 쓸 수 있는 닉네임이에요."; nickMsg.className = "ob-msg ok"; }
  const phone = $("#obPhoneInput").value.trim();
  const phoneOk = !phone || validPhone(phone); /* 전화번호는 선택 입력 */
  $("#obPhoneInput").classList.toggle("invalid", Boolean(phone) && !phoneOk);
  $("#obPhoneInput").classList.toggle("valid", phoneOk);
  const ok = nickOk && Boolean(dept) && Boolean(obState.gradeYear) && phoneOk;
  $("#obProfileNext").disabled = !ok;
  const msg = $("#obProfileMsg");
  if (ok || !nickOk) msg.textContent = "";
  else {
    msg.textContent = !dept && !obState.gradeYear ? "학과와 학년을 골라주세요."
      : !dept ? "학과를 골라주세요."
      : !obState.gradeYear ? "학년을 골라주세요."
      : "전화번호를 적으려면 숫자 10~11자리로 적어주세요. 비워둬도 돼요";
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
    nickname: obState.nick, phone: obState.phone,
    dept: obState.dept, gradeYear: obState.gradeYear,
    interests: [...actor.interests],
    onboarded: true, guest: false,
  };
  saveActor(); syncProfile(); renderAll();
  $("#obCardName").textContent = actor.nickname;
  $("#obCardMeta").textContent = profileMeta();
  $("#obCardPhone").textContent = actor.phone ? `${formatPhone(actor.phone)} (전화번호는 거래방에서만 상대에게 보여요)` : "전화번호는 안 적었어요. 거래가 확정되면 거래방에서 선택으로 적을 수 있어요";
  $("#obCardInterests").innerHTML = actor.interests.length
    ? actor.interests.map((label) => `<span>${esc(label)}</span>`).join("")
    : "<span>관심 설정은 나중에 해도 돼요</span>";
  hideOnboarding(); switchTab("market");
  toast(`${actor.nickname}님, 환영해요. 관심 학과·강의는 홈에서 고를 수 있어요`);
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

  $("#obStartBtn").addEventListener("click", () => obShow("profile"));
  $$("[data-ob-guest]").forEach((b) => b.addEventListener("click", obGuest));
  $$("[data-ob-back]").forEach((b) => b.addEventListener("click", () => {
    const idx = OB_ORDER.indexOf(obScreen);
    if (idx > 0) obShow(OB_ORDER[idx - 1]);
  }));

  const phoneInput = $("#obPhoneInput");
  phoneInput.addEventListener("input", () => {
    phoneInput.value = formatPhone(phoneInput.value);
    obCheckProfile();
  });
  phoneInput.addEventListener("blur", obCheckProfile);

  $("#obNickInput").addEventListener("input", obCheckProfile);
  $("#obDeptSelect").addEventListener("change", obCheckProfile);
  const deptCustom = document.getElementById("obDeptCustom");
  if (deptCustom) deptCustom.addEventListener("input", obCheckProfile);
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
    obState.dept = obDeptValue();
    obState.phone = formatPhone($("#obPhoneInput").value);
    obFinish();
  });

  $("#obInterestNext").addEventListener("click", obFinish);
  $("#obInterestSkip").addEventListener("click", () => { obState.interests = []; obFinish(); });
  $("#obHomeBtn").addEventListener("click", () => {
    hideOnboarding(); switchTab("market");
    toast(`${actor.nickname}님, 환영해요`);
  });

  /* 첫 방문에는 장터부터 보여준다. 온보딩은 구매 신청/책 팔기/구해요를
     누를 때 requireOnboarded가 연다 (가상 사용자 테스트: 첫 화면 오버레이 이탈 방지) */
}

/* ---------- 내 매물 관리 / 신고 ---------- */
let editingListingId = null;
function startEditListing(id) {
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  editingListingId = id;
  closeSheet(); switchTab("sell");
  const f = $("#sellForm");
  fieldOf(f, "course").value = l.course || ""; fieldOf(f, "title").value = l.title || "";
  fieldOf(f, "publisher").value = l.publisher || "";
  coverCandidates = []; coverShowAll = false;
  selectedCover = l.cover_url ? { url: l.cover_url, title: l.title || "", publisher: l.publisher || "", year: "", listPrice: null } : null;
  renderCoverCandidates(); renderSelectedCover();
  $("#coverStatus").textContent = selectedCover ? "지금 올라간 표지예요. 바꾸려면 다시 찾아서 골라주세요." : "";
  fieldOf(f, "edition").value = l.edition || ""; fieldOf(f, "price").value = l.price || "";
  fieldOf(f, "listPrice").value = l.list_price || ""; fieldOf(f, "description").value = l.description || "";
  sellChoice.category = l.category || "전공"; sellChoice.grade = l.grade || "상"; sellChoice.place = l.place || PLACES[0];
  for (const [boxId, val] of [["categoryChoices", sellChoice.category], ["gradeChoices", sellChoice.grade], ["placeChoices", sellChoice.place]]) {
    $$(".choice", document.getElementById(boxId)).forEach((x) => {
      const on = x.dataset.value === val;
      x.classList.toggle("active", on); x.setAttribute("aria-checked", on ? "true" : "false");
    });
  }
  $$("#conditionChecks input").forEach((c) => { c.checked = (l.conditions || []).includes(c.value); });
  setSellMore(true); /* 수정할 때는 접힌 항목까지 다 보여준다 */
  priceAuto = false; /* 이미 올라간 가격은 판매자가 정한 값으로 보고 자동으로 바꾸지 않는다 */
  $("#sellSubmit").textContent = "수정 저장하기";
  updateSellProgress(); updatePriceGuide();
  toast("수정할 내용을 고치고 저장해주세요");
}
async function toggleSoldListing(id) {
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  const next = l.status === "sold" ? "available" : "sold";
  await dbUpdate("listings", id, { status: next });
  l.status = next;
  toast(next === "sold" ? "판매완료로 표시했어요" : "다시 판매중으로 바꿨어요");
  closeSheet(); await refresh(true);
}
async function deleteListing(id) {
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  if (!confirm(`'${l.title}' 매물을 삭제할까요?`)) return;
  if (useSupabase) {
    const { error } = await sb.from("listings").delete().eq("id", id);
    if (error) { toast("삭제에 실패했어요"); return; }
  }
  listings = listings.filter((x) => x.id !== id);
  favorites.delete(id);
  saveDemo();
  toast("매물을 삭제했어요");
  closeSheet(); await refresh(true);
}
function openReportForm(id) {
  const l = listings.find((x) => x.id === id);
  if (!l) return;
  openSheet("매물 신고", `<form id="reportForm" class="form-card">
    <p class="small-text" style="font-size:15px;color:var(--text)"><strong>${esc(l.title)}</strong> · ${esc(l.seller_nickname || "")}</p>
    <label class="field">신고 이유 <em class="req">필수</em>
      <select name="reason" required>
        <option value="">골라주세요</option><option>책 상태가 설명과 달라요</option>
        <option>돈만 받고 책을 안 놔뒀어요</option><option>연락이 안 돼요</option>
        <option>사기 의심</option><option>기타</option>
      </select></label>
    <label class="field">자세한 내용 <small class="optional">선택</small>
      <textarea name="detail" rows="3" placeholder="무슨 일이 있었는지 적어주세요"></textarea></label>
    <button class="primary-btn full" type="submit">신고하기</button>
  </form>`);
  $("#reportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const row = { listing_id: l.id, reporter_id: actor.id, seller_id: l.seller_id,
      reason: String(fd.get("reason")), detail: String(fd.get("detail") || "").trim() };
    if (useSupabase) { try { await sb.from("reports").insert(row); } catch (_) {} }
    reports.unshift({ ...row, id: uid(), created_at: nowIso() });
    saveReports();
    toast("신고했어요. 확인 후 조치할게요");
    closeSheet();
  });
}
/* ---------- 표지 자동 찾기 (카카오 책 검색 우선, Google Books 폴백) ---------- */
let coverCandidates = [];
let coverShowAll = false; // 후보가 많으면 찾기 힘들어 처음 4개만 보여주고 "더 보기"로 펼친다
let selectedCover = null; // { url, title, publisher, listPrice }
function coverThumbUrl(raw) {
  if (!raw) return "";
  let u = String(raw).replace(/^http:\/\//, "https://");
  // 카카오 썸네일(search1.kakaocdn.net/thumb/R120x174.../?fname=원본)은 원본 이미지로 교체
  const fname = u.match(/[?&]fname=([^&]+)/);
  if (/kakaocdn\.net\/thumb\//.test(u) && fname) {
    try { u = decodeURIComponent(fname[1]).replace(/^http:\/\//, "https://"); } catch (_) {}
  }
  u = u.replace(/([?&])edge=curl&?/, "$1").replace(/[?&]$/, "");
  if (/books\.google/.test(u)) u = u.replace(/([?&]zoom=)\d+/, "$11");
  return u;
}
async function searchKakaoBooks(q) {
  const key = (window.APP_CONFIG || {}).kakaoRestApiKey;
  if (!key) throw new Error("kakao key missing");
  const res = await fetch(`https://dapi.kakao.com/v3/search/book?query=${encodeURIComponent(q)}&size=30`, {
    headers: { Authorization: `KakaoAK ${key}` },
  });
  if (res.status === 429) { const e = new Error("quota"); e.quota = true; throw e; }
  if (!res.ok) throw new Error("kakao books " + res.status);
  const data = await res.json();
  return (data.documents || []).map((d) => ({
    title: d.title || "", publisher: d.publisher || "", authors: (d.authors || []).join(", "),
    year: String(d.datetime || "").slice(0, 4),
    url: coverThumbUrl(d.thumbnail || ""),
    listPrice: d.price > 0 ? Math.round(d.price) : null,
  })).filter((c) => c.url && c.title);
}
async function searchGoogleBooks(q) {
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books`);
  if (res.status === 429) { const e = new Error("quota"); e.quota = true; throw e; }
  if (!res.ok) throw new Error("google books " + res.status);
  const data = await res.json();
  return (data.items || []).map((it) => {
    const v = it.volumeInfo || {};
    const lp = (it.saleInfo || {}).listPrice || {};
    return {
      title: v.title || "", publisher: v.publisher || "", authors: (v.authors || []).join(", "),
      year: String(v.publishedDate || "").slice(0, 4),
      url: coverThumbUrl((v.imageLinks || {}).thumbnail || (v.imageLinks || {}).smallThumbnail || ""),
      listPrice: lp.currencyCode === "KRW" && lp.amount ? Math.round(lp.amount) : null,
    };
  }).filter((c) => c.url && c.title);
}
async function searchOpenLibrary(q) {
  const res = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=8&fields=title,publisher,author_name,cover_i,first_publish_year`);
  if (!res.ok) throw new Error("open library " + res.status);
  const data = await res.json();
  return (data.docs || []).filter((d) => d.cover_i && d.title).map((d) => ({
    title: d.title, publisher: (d.publisher || [])[0] || "", authors: (d.author_name || []).join(", "),
    year: d.first_publish_year ? String(d.first_publish_year) : "",
    url: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`, listPrice: null,
  }));
}
async function findCoverCandidates(title, publisher) {
  const found = [], seen = new Set();
  let quotaHit = false;
  const add = (list) => {
    for (const c of list) {
      const key = (c.title + "|" + c.publisher + "|" + (c.year || "")).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); found.push(c);
    }
  };
  // 1차: 카카오 책 검색 (한국 책 표지·정가가 잘 나옴)
  const kakaoQueries = publisher ? [`${title} ${publisher}`, title] : [title];
  for (const q of kakaoQueries) {
    if (found.length >= 12) break;
    try { add(await searchKakaoBooks(q)); }
    catch (e) { if (e.quota) quotaHit = true; break; }
  }
  // 2차 폴백: Google Books → Open Library
  if (found.length < 4) {
    const queries = [];
    if (publisher) queries.push(`intitle:${title} inpublisher:${publisher}`, `${title} ${publisher}`);
    queries.push(`intitle:${title}`, title);
    for (const q of queries) {
      if (found.length >= 12) break;
      try { add(await searchGoogleBooks(q)); }
      catch (e) { if (e.quota) { quotaHit = true; break; } }
    }
  }
  if (found.length < 4) {
    try { add(await searchOpenLibrary(publisher ? `${title} ${publisher}` : title)); } catch (_) {}
  }
  const norm = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
  const nt = norm(title);
  found.sort((a, b) => {
    const score = (c) => {
      const ct = norm(c.title);
      const base = ct === nt ? 100 : ct.startsWith(nt) ? 60 : ct.includes(nt) ? 30 : 0;
      return base - Math.abs(ct.length - nt.length)
        + (publisher && norm(c.publisher).includes(norm(publisher)) ? 50 : 0)
        + Math.min(9, Math.max(0, (parseInt(c.year, 10) || 2000) - 2000) / 3);
    };
    return score(b) - score(a);
  });
  return { candidates: found.slice(0, 12), quotaHit };
}
function renderCoverCandidates() {
  const box = $("#coverCandidates");
  const visible = coverShowAll ? coverCandidates : coverCandidates.slice(0, 4);
  const hiddenCount = coverCandidates.length - visible.length;
  box.innerHTML = visible.map((c) => {
    const i = coverCandidates.indexOf(c);
    return `
    <button class="cover-cand ${selectedCover && selectedCover.url === c.url ? "active" : ""}"
      type="button" role="radio" aria-checked="${selectedCover && selectedCover.url === c.url}"
      data-cover-idx="${i}">
      <img src="${esc(c.url)}" alt="" loading="lazy" onerror="this.closest('.cover-cand').remove()" />
      <strong>${esc(c.title)}</strong>
      <span>${esc([c.publisher, c.year].filter(Boolean).join(" · ") || "출판사 정보 없음")}</span>
      ${c.authors ? `<span>${esc(c.authors)}</span>` : ""}
    </button>`;
  }).join("") + (hiddenCount > 0
    ? `<button class="cover-more-btn" type="button" data-cover-more>후보 ${hiddenCount}개 더 보기</button>`
    : coverShowAll && coverCandidates.length > 4
      ? `<button class="cover-more-btn" type="button" data-cover-less>후보 접기</button>`
      : "");
}
function renderSelectedCover() {
  const box = $("#coverSelected");
  if (!selectedCover) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  $("#coverSelectedImg").src = selectedCover.url;
  $("#coverSelectedTitle").textContent = selectedCover.title || "고른 표지";
  $("#coverSelectedMeta").textContent = [selectedCover.publisher, selectedCover.year].filter(Boolean).join(" · ");
}
function pickCover(c) {
  selectedCover = c;
  const f = $("#sellForm");
  if (c.publisher && !String(fieldOf(f, "publisher").value).trim()) fieldOf(f, "publisher").value = c.publisher;
  if (c.listPrice && !String(fieldOf(f, "listPrice").value).trim()) {
    fieldOf(f, "listPrice").value = c.listPrice;
    updateSellProgress(); updatePriceSuggest();
  }
  renderCoverCandidates(); renderSelectedCover();
  $("#coverStatus").textContent = "이 표지로 올려요. 실물 사진을 같이 올리면 실물 사진이 먼저 보여요.";
}
function clearCover() {
  selectedCover = null; coverCandidates = []; coverShowAll = false;
  renderCoverCandidates(); renderSelectedCover();
  $("#coverStatus").textContent = "";
}
async function onCoverSearch() {
  setSellMore(true); /* 표지 후보가 접힌 영역에 있어 먼저 펼친다 */
  const f = $("#sellForm");
  const title = String(fieldOf(f, "title").value).trim() || String(fieldOf(f, "course").value).trim();
  const publisher = String(fieldOf(f, "publisher").value).trim();
  const status = $("#coverStatus"), btn = $("#coverSearchBtn");
  if (!title) {
    status.textContent = "먼저 책 제목을 적어주세요.";
    fieldOf(f, "title").focus();
    return;
  }
  setBusy(btn, true, "표지 찾는 중…");
  status.textContent = `'${title}' 표지를 찾고 있어요…`;
  try {
    const { candidates, quotaHit } = await findCoverCandidates(title, publisher);
    coverCandidates = candidates;
    coverShowAll = false;
    renderCoverCandidates();
    if (candidates.length) {
      status.textContent = candidates.length > 4
        ? `표지 후보 ${candidates.length}개를 찾았어요. 먼저 4개를 보여드릴게요. 맞는 게 없으면 "더 보기"를 눌러주세요.`
        : `표지 후보 ${candidates.length}개를 찾았어요. 내 책과 같은 걸 골라주세요.`;
    } else if (quotaHit) {
      status.textContent = "지금 표지 검색이 잠시 막혔어요(검색 한도). 잠시 뒤 다시 누르거나, 아래 실물 사진을 올려주세요. 표지가 없어도 매물은 올라가요.";
    } else {
      status.textContent = "표지를 못 찾았어요. 출판사를 적어 다시 찾거나, 아래 실물 사진을 올려주세요. 표지가 없어도 매물은 올라가요.";
    }
  } catch (_) {
    status.textContent = "표지 검색에 실패했어요. 인터넷 연결을 확인하거나 실물 사진을 올려주세요.";
  } finally { setBusy(btn, false); }
}

/* ---------- 강의계획서 사진으로 책 찾기 (Gemini AI) ----------
   수강 과목/강의계획서 캡처를 올리면 AI가 과목명을 읽어내고,
   장터 매물 중 해당 강의 책이 있는 것을 과목별로 보여준다.
   사진은 브라우저에서 압축해 Gemini로만 보내고, 서버에 저장하지 않는다. */
let scanCourses = []; // [{ course, bookTitle, author, publisher }] — 강의명과 교재명은 다를 수 있다

const normName = (v) => String(v || "").toLowerCase().replace(/[\s·\-_()[\],.]/g, "");
function nameKeyHit(key, value) {
  const v = normName(value);
  return Boolean(key && v && key.length >= 2 && v.length >= 2 && (v.includes(key) || key.includes(v)));
}
/* 강의명과 책 제목은 다른 경우가 많다(예: 식품유통론 강의 → 농식품유통론 교재).
   이미 쌓인 매물·구해요의 (강의명, 책제목) 쌍으로 서로를 추정해 매칭 키를 넓힌다. */
function courseBookPairs() {
  const pairs = [];
  listings.forEach((l) => { if (l.course && l.title) pairs.push({ course: l.course, title: l.title, example: Boolean(l.is_example) }); });
  wants.forEach((w) => { if (w.course && w.title) pairs.push({ course: w.course, title: w.title, example: Boolean(w.is_example) }); });
  return pairs;
}
function knownBooksFor(item) {
  /* 이 강의는 보통 어떤 책을 쓰는지: 강의명이 맞는 쌍의 책 제목을 빈도순으로 */
  const counts = new Map();
  courseBookPairs().forEach((p) => {
    if (!nameKeyHit(normName(item.course), p.course)) return;
    if (normName(p.title) === normName(item.course)) return;
    const cur = counts.get(normName(p.title)) || { title: p.title, n: 0, example: true };
    cur.n += 1; cur.example = cur.example && p.example;
    counts.set(normName(p.title), cur);
  });
  return [...counts.values()].sort((a, b) => (a.example - b.example) || (b.n - a.n)).map((x) => x.title);
}
function knownCoursesFor(item) {
  const book = item.bookTitle || item.book;
  if (!book) return [];
  const counts = new Map();
  courseBookPairs().forEach((p) => {
    if (!nameKeyHit(normName(book), p.title)) return;
    if (normName(p.course) === normName(book)) return;
    const cur = counts.get(normName(p.course)) || { course: p.course, n: 0, example: true };
    cur.n += 1; cur.example = cur.example && p.example;
    counts.set(normName(p.course), cur);
  });
  return [...counts.values()].sort((a, b) => (a.example - b.example) || (b.n - a.n)).map((x) => x.course);
}
function scanKeys(item) {
  const book = item.bookTitle || item.book || "";
  const names = [item.course, book, ...knownBooksFor(item), ...knownCoursesFor(item)];
  return [...new Set(names.map(normName).filter((k) => k.length >= 2))];
}
function scanBookLabel(item) {
  const book = item.bookTitle || item.book || "";
  if (book && normName(book) !== normName(item.course)) {
    const extra = [item.author, item.publisher].filter(Boolean).join(" · ");
    return `교재: ${book}${extra ? ` (${extra})` : ""}`;
  }
  const known = knownBooksFor(item)[0];
  return known ? `장터에선 보통 「${known}」 책을 써요` : "";
}
function scanChipLabel(item) {
  const book = item.bookTitle || item.book || "";
  return book && normName(book) !== normName(item.course) ? `${item.course} · 교재: ${book}` : item.course;
}
function scanMatches(item) {
  const keys = scanKeys(item);
  if (!keys.length) return [];
  return listings.filter((l) => l.status === "available"
    && keys.some((k) => nameKeyHit(k, l.course) || nameKeyHit(k, l.title)))
    .sort((a, b) => a.price - b.price);
}
function renderScanResults() {
  const chipBox = document.getElementById("scanCourses");
  const resultBox = document.getElementById("scanResults");
  if (!chipBox || !resultBox) return;
  if (!scanCourses.length) { chipBox.innerHTML = ""; resultBox.innerHTML = ""; return; }
  chipBox.innerHTML = `<p class="scan-course-k">AI가 읽은 과목 ${scanCourses.length}개 · 틀린 과목은 ×로 지워주세요</p>
    <div class="scan-chips">${scanCourses.map((c, i) =>
      `<span class="scan-chip">${esc(scanChipLabel(c))}<button type="button" data-scan-remove="${i}" aria-label="${esc(c.course)} 지우기">×</button></span>`).join("")}</div>
    <div class="scan-add-row">
      <input id="scanAddInput" type="text" placeholder="빠진 과목 추가 (예: 식품유통론 / 농식품유통론)" autocomplete="off" aria-label="과목 직접 추가" />
      <button class="secondary-btn" id="scanAddBtn" type="button">과목 추가</button>
    </div>`;
  resultBox.innerHTML = scanCourses.map((c, i) => {
    const found = scanMatches(c);
    return `<div class="scan-group">
      <div class="scan-group-head"><h3>${esc(c.course)}${scanBookLabel(c) ? ` <small>· ${esc(scanBookLabel(c))}</small>` : ""}</h3>
      <span class="${found.length ? "" : "none"}">${found.length ? `매물 ${found.length}권` : "매물 없음"}</span></div>
      ${found.length
        ? `<div class="scan-grid">${found.map(listingCard).join("")}</div>`
        : `<div class="want-alert-card scan">
            <p class="want-alert-lead">아직 이 강의 책이 없어요. 올라오면 알림 받을래요?</p>
            <button class="primary-btn full want-alert-btn" data-scan-want="${i}" type="button">🔔 올라오면 알림 받기</button>
          </div>`}
    </div>`;
  }).join("");
}
async function compressForScan(file) {
  /* 긴 변 1600px 이하 JPEG로 줄여 base64로 보낸다 (글자가 읽힐 만큼은 유지) */
  const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}
async function readCoursesFromPhoto(dataUrl) {
  /* 키는 서버(Vercel 환경변수)에만 있다. 사진은 /api/scan 으로 보내 과목 목록만 받는다. */
  const base64 = dataUrl.split(",")[1] || "";
  const res = await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64 }),
  });
  if (!res.ok) throw new Error("scan-" + res.status);
  const json = await res.json();
  const seen = new Set();
  return (json.courses || []).map((x) => {
    const course = String(x.course || "").trim();
    let bookTitle = String(x.bookTitle || x.book || "").trim();
    if (normName(bookTitle) === normName(course)) bookTitle = "";
    return {
      course,
      bookTitle,
      author: String(x.author || "").trim(),
      publisher: String(x.publisher || "").trim(),
    };
  }).filter((x) => x.course && !seen.has(normName(x.course)) && seen.add(normName(x.course)));
}
function initScan() {
  const btn = document.getElementById("scanBtn");
  const fileInput = document.getElementById("scanFile");
  if (!btn || !fileInput) return;
  const status = document.getElementById("scanStatus");
  btn.addEventListener("click", () => fileInput.click());
  document.getElementById("scanResetBtn").addEventListener("click", () => {
    scanCourses = [];
    document.getElementById("scanPreviewWrap").classList.add("hidden");
    status.textContent = "";
    renderScanResults();
    fileInput.value = "";
    fileInput.click();
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    scanCourses = [];
    renderScanResults();
    status.innerHTML = `<span class="scan-spin" aria-hidden="true"></span>AI가 사진을 읽는 중이에요…`;
    setBusy(btn, true, "읽는 중…");
    try {
      const dataUrl = await compressForScan(file);
      const preview = document.getElementById("scanPreview");
      preview.src = dataUrl;
      document.getElementById("scanPreviewWrap").classList.remove("hidden");
      scanCourses = await readCoursesFromPhoto(dataUrl);
      if (!scanCourses.length) {
        status.textContent = "사진에서 과목명을 찾지 못했어요. 과목 이름이 잘 보이는 화면으로 다시 캡처해서 올려주세요.";
      } else {
        const hit = scanCourses.filter((c) => scanMatches(c).length).length;
        status.textContent = `과목 ${scanCourses.length}개를 읽었어요. 그중 ${hit}개 과목은 장터에 책이 있어요.`;
      }
      renderScanResults();
    } catch (err) {
      console.error(err);
      status.textContent = "사진을 읽지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요. 급하면 위 검색창에 강의명을 직접 적어도 돼요.";
    } finally {
      setBusy(btn, false);
      fileInput.value = "";
    }
  });
  document.getElementById("scanCard").addEventListener("click", (e) => {
    const remove = e.target.closest("[data-scan-remove]");
    if (remove) {
      scanCourses.splice(Number(remove.dataset.scanRemove), 1);
      renderScanResults();
      return;
    }
    if (e.target.closest("#scanAddBtn")) {
      const input = document.getElementById("scanAddInput");
      const name = String(input.value || "").trim();
      if (!name) return;
      const [courseName, bookName] = name.split("/").map((v) => v.trim());
      if (!scanCourses.some((c) => normName(c.course) === normName(courseName))) {
        scanCourses.push({ course: courseName, bookTitle: bookName || "", author: "", publisher: "" });
      }
      renderScanResults();
      return;
    }
    const want = e.target.closest("[data-scan-want]");
    if (want) {
      const c = scanCourses[Number(want.dataset.scanWant)];
      if (c) openWantAlert({ course: c.course, title: c.bookTitle || knownBooksFor(c)[0] || c.course });
    }
  });
  document.getElementById("scanCard").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.id === "scanAddInput") {
      e.preventDefault();
      document.getElementById("scanAddBtn")?.click();
    }
  });
}


/* ---------- 강의시간표 사진으로 팔기 (Gemini AI) ----------
   지난 학기 시간표/수강 과목 캡처를 올리면 AI가 과목을 읽고,
   과목마다 구해요 수요(찾는 사람 수)와 기존 매물 시세를 보여준다.
   사진은 구매용 찾기와 같은 /api/scan 을 재사용하고, 서버에 저장하지 않는다. */
let sellScanCourses = []; // [{ course, bookTitle, author, publisher }]
function nameHit(keys, a, b) {
  return keys.some((k) => nameKeyHit(k, a) || nameKeyHit(k, b));
}
function sellScanDemand(item) {
  const keys = scanKeys(item);
  if (!keys.length) return [];
  /* 예시 글과 내 구해요는 수요로 세지 않는다 */
  return wants.filter((w) => !w.is_example && w.buyer_id !== actor.id && nameHit(keys, w.course, w.title));
}
function sellScanMarket(item) {
  const keys = scanKeys(item);
  if (!keys.length) return [];
  return listings.filter((l) => l.status === "available" && !l.is_example && l.seller_id !== actor.id && nameHit(keys, l.course, l.title))
    .sort((a, b) => a.price - b.price);
}
function renderSellScanResults() {
  const chipBox = document.getElementById("sellScanCourses");
  const resultBox = document.getElementById("sellScanResults");
  if (!chipBox || !resultBox) return;
  if (!sellScanCourses.length) { chipBox.innerHTML = ""; resultBox.innerHTML = ""; if (bulkItems.length) clearBulk(); return; }
  if (bulkItems.length && bulkSourceKey !== bulkCoursesKey()) clearBulk();
  chipBox.innerHTML = `<p class="scan-course-k">AI가 읽은 과목 ${sellScanCourses.length}개 · 팔 책이 없는 과목은 ×로 지워주세요</p>
    <div class="scan-chips">${sellScanCourses.map((c, i) =>
      `<span class="scan-chip">${esc(scanChipLabel(c))}<button type="button" data-sell-scan-remove="${i}" aria-label="${esc(c.course)} 지우기">×</button></span>`).join("")}</div>
    <div class="scan-add-row">
      <input id="sellScanAddInput" type="text" placeholder="빠진 과목 추가 (예: 식품유통론 / 농식품유통론)" autocomplete="off" aria-label="과목 직접 추가" />
      <button class="secondary-btn" id="sellScanAddBtn" type="button">과목 추가</button>
    </div>`;
  /* 찾는 사람이 있는 과목을 위로 — 팔릴 확률이 높은 책부터 */
  const rows = sellScanCourses.map((c, i) => ({ c, i, demand: sellScanDemand(c), market: sellScanMarket(c) }))
    .sort((a, b) => b.demand.length - a.demand.length || a.market.length - b.market.length);
  const bulkCta = `<div class="bulk-cta">
      <div><strong>읽은 과목 ${sellScanCourses.length}개, 한 번에 등록할 수 있어요</strong>
      <span>과목마다 상태·가격만 정하면 표지와 추천 가격은 자동으로 채워져요.</span></div>
      <button class="primary-btn small" type="button" data-bulk-open>한 번에 등록하기</button>
    </div>`;
  resultBox.innerHTML = bulkCta + rows.map(({ c, i, demand, market }) => {
    const maxWant = demand.reduce((m, w) => Math.max(m, Number(w.max_price) || 0), 0);
    const demandLine = demand.length
      ? `<p class="sell-scan-demand">🔥 찾는 사람 ${demand.length}명${maxWant ? ` · 최대 ${won(maxWant)}까지 사겠다고 했어요` : ""} — 지금 올리면 팔릴 확률이 높아요</p>`
      : `<p class="sell-scan-quiet">아직 찾는 사람은 없어요. 그래도 개강 때 후배가 검색할 수 있어요.</p>`;
    const marketLine = market.length
      ? `<p class="sell-scan-market">지금 장터 시세 ${won(market[0].price)}${market.length > 1 ? ` ~ ${won(market[market.length - 1].price)}` : ""} · 매물 ${market.length}권</p>`
      : `<p class="sell-scan-market">지금 장터에 같은 강의 매물이 없어요 — 첫 매물이 될 수 있어요.</p>`;
    return `<div class="scan-group sell-scan-group${demand.length ? " hot" : ""}">
      <div class="scan-group-head"><h3>${esc(c.course)}${scanBookLabel(c) ? ` <small>· ${esc(scanBookLabel(c))}</small>` : ""}</h3>
      <span class="${demand.length ? "" : "none"}">${demand.length ? `찾는 사람 ${demand.length}명` : "수요 없음"}</span></div>
      ${demandLine}${marketLine}
      <button class="primary-btn small sell-scan-sell" data-sell-scan-sell="${i}" type="button">이 책 팔기</button>
    </div>`;
  }).join("");
}
function startSellFromScan(item) {
  if (!item) return;
  editingListingId = null;
  $("#sellSubmit").textContent = "매물 올리기";
  switchTab("sell");
  const f = $("#sellForm");
  /* 강의명과 책 제목은 따로 채운다. 교재명을 모르면 장터에서 이 강의에 쓰는 책을 추정해 넣고,
     그래도 모르면 책 제목 칸은 비워둔다(강의명을 복사하면 표지 검색이 틀어진다). */
  const bookTitle = item.bookTitle || knownBooksFor(item)[0] || "";
  fieldOf(f, "course").value = item.course;
  fieldOf(f, "title").value = bookTitle;
  if (item.publisher) fieldOf(f, "publisher").value = item.publisher;
  updateSellProgress(); updatePriceSuggest();
  f.scrollIntoView({ behavior: "smooth", block: "start" });
  if (bookTitle) {
    toast(`${item.course} · 「${bookTitle}」 정보를 채워뒀어요. 표지부터 찾아볼게요`);
    /* 표지·정가는 책 제목+출판사로 바로 찾아 가격 추천까지 이어지게 한다 */
    setTimeout(() => { onCoverSearch(); }, 350);
  } else {
    toast(`${item.course} 강의명만 채웠어요. 책 제목을 적어주세요 (강의명과 다를 수 있어요)`);
    setTimeout(() => { fieldOf(f, "title").focus(); }, 350);
  }
}
function initSellScan() {
  const btn = document.getElementById("sellScanBtn");
  const fileInput = document.getElementById("sellScanFile");
  if (!btn || !fileInput) return;
  const status = document.getElementById("sellScanStatus");
  btn.addEventListener("click", () => fileInput.click());
  document.getElementById("sellScanResetBtn").addEventListener("click", () => {
    sellScanCourses = [];
    document.getElementById("sellScanPreviewWrap").classList.add("hidden");
    status.textContent = "";
    renderSellScanResults();
    fileInput.value = "";
    fileInput.click();
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    sellScanCourses = [];
    renderSellScanResults();
    status.innerHTML = `<span class="scan-spin" aria-hidden="true"></span>AI가 사진을 읽는 중이에요…`;
    setBusy(btn, true, "읽는 중…");
    try {
      const dataUrl = await compressForScan(file);
      document.getElementById("sellScanPreview").src = dataUrl;
      document.getElementById("sellScanPreviewWrap").classList.remove("hidden");
      sellScanCourses = await readCoursesFromPhoto(dataUrl);
      if (!sellScanCourses.length) {
        status.textContent = "사진에서 과목명을 찾지 못했어요. 과목 이름이 잘 보이는 시간표 화면으로 다시 캡처해서 올려주세요.";
      } else {
        const hot = sellScanCourses.filter((c) => sellScanDemand(c).length).length;
        status.textContent = `과목 ${sellScanCourses.length}개를 읽었어요.${hot ? ` 그중 ${hot}개 과목은 찾는 사람이 있어요.` : " 아직 찾는 사람은 없지만, 올려두면 개강 때 후배가 찾을 수 있어요."}`;
      }
      renderSellScanResults();
    } catch (err) {
      console.error(err);
      status.textContent = "사진을 읽지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요. 급하면 아래 폼에 강의명을 직접 적어도 돼요.";
    } finally {
      setBusy(btn, false);
      fileInput.value = "";
    }
  });
  document.getElementById("sellScanCard").addEventListener("click", (e) => {
    const remove = e.target.closest("[data-sell-scan-remove]");
    if (remove) {
      sellScanCourses.splice(Number(remove.dataset.sellScanRemove), 1);
      renderSellScanResults();
      return;
    }
    if (e.target.closest("#sellScanAddBtn")) {
      const input = document.getElementById("sellScanAddInput");
      const name = String(input.value || "").trim();
      if (!name) return;
      const [courseName, bookName] = name.split("/").map((v) => v.trim());
      if (!sellScanCourses.some((c) => normName(c.course) === normName(courseName))) {
        sellScanCourses.push({ course: courseName, bookTitle: bookName || "", author: "", publisher: "" });
      }
      renderSellScanResults();
      return;
    }
    if (e.target.closest("[data-bulk-open]")) { openBulk(); return; }
    const sell = e.target.closest("[data-sell-scan-sell]");
    if (sell) startSellFromScan(sellScanCourses[Number(sell.dataset.sellScanSell)]);
  });
  document.getElementById("sellScanCard").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.id === "sellScanAddInput") {
      e.preventDefault();
      document.getElementById("sellScanAddBtn")?.click();
    }
  });
}

/* ---------- 시간표 스캔 후 일괄 등록 ----------
   읽은 과목을 한 번에 등록한다. 과목마다 등록 체크박스·상태 등급·가격만 빠르게 정하면 되고,
   표지는 카카오 책 검색으로 자동 매칭을 시도해 실패하면 CSS 표지로 올라간다.
   가격은 기존 AI 가격 추천 규칙(등급 비율 + 상태 항목 가감)을 그대로 재사용한다.
   잘못된 매물이 올라가지 않도록 등록 전 확인 단계를 거친다. */
let bulkItems = [];
let bulkStage = "edit"; // edit | confirm | done
let bulkPlace = PLACES[0];
let bulkCategory = "전공";
let bulkSourceKey = "";
let bulkBusy = false;
let bulkCoverToken = 0;
let bulkMsg = "";
const bulkCoursesKey = () => JSON.stringify(sellScanCourses.map((c) => [c.course, c.bookTitle || "", c.publisher || ""]));
function clearBulk() {
  bulkItems = []; bulkStage = "edit"; bulkMsg = ""; bulkCoverToken += 1;
  const box = document.getElementById("bulkBox");
  if (box) box.innerHTML = "";
}
function bulkMedian(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function bulkRecommendedPrice(item) {
  if (!item.listPrice) return 0;
  return roundPrice(item.listPrice * calcSuggestedRatio(item.grade, item.conditions).ratio / 100);
}
function applyBulkAutoPrice(item) {
  if (!item.priceAuto || item.done) return;
  const rec = bulkRecommendedPrice(item);
  if (rec) { item.price = rec; item.priceSource = "추천"; return; }
  const med = bulkMedian(item.marketPrices);
  if (med) { item.price = roundPrice(med); item.priceSource = "시세"; }
}
function openBulk() {
  if (!sellScanCourses.length) return;
  if (bulkItems.length && bulkSourceKey === bulkCoursesKey()) {
    document.getElementById("bulkBox")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  bulkSourceKey = bulkCoursesKey();
  bulkStage = "edit"; bulkMsg = "";
  bulkPlace = sellChoice.place || PLACES[0];
  bulkCategory = sellChoice.category || "전공";
  bulkItems = sellScanCourses.map((c) => {
    const title = c.bookTitle || knownBooksFor(c)[0] || "";
    const item = {
      course: c.course, title, publisher: c.publisher || "", author: c.author || "",
      grade: "상", conditions: [], price: "", priceAuto: true, priceSource: "",
      listPrice: null, coverUrl: "", coverTitle: "", coverState: title ? "idle" : "none",
      checked: Boolean(title), done: false, error: "",
      demandCount: sellScanDemand(c).length,
      marketPrices: sellScanMarket(c).map((l) => Number(l.price) || 0).filter(Boolean),
    };
    applyBulkAutoPrice(item);
    return item;
  });
  renderBulk();
  document.getElementById("bulkBox")?.scrollIntoView({ behavior: "smooth", block: "start" });
  matchBulkCovers();
}
function bulkCoverScore(cand, item) {
  const nt = normName(item.title), ct = normName(cand.title);
  if (!nt || !ct) return 0;
  let score = 0;
  if (ct === nt) score = 4;
  else if (ct.includes(nt) || nt.includes(ct)) score = 3;
  else {
    const words = String(item.title).split(/\s+/).map(normName).filter((w) => w.length >= 2);
    score = Math.min(2, words.filter((w) => ct.includes(w)).length);
  }
  if (item.publisher && normName(cand.publisher).includes(normName(item.publisher))) score += 2;
  return score;
}
async function matchOneBulkCover(item) {
  if (!item.title.trim()) { item.coverState = "none"; return; }
  item.coverState = "loading";
  try {
    const queries = item.publisher ? [`${item.title} ${item.publisher}`, item.title] : [item.title];
    let best = null, bestScore = 0;
    for (const q of queries) {
      const cands = await searchKakaoBooks(q);
      for (const cand of cands) {
        const s = bulkCoverScore(cand, item);
        if (s > bestScore) { best = cand; bestScore = s; }
      }
      if (bestScore >= 4) break;
    }
    if (best && bestScore >= 3) {
      item.coverUrl = best.url; item.coverTitle = best.title; item.coverState = "found";
      if (!item.publisher && best.publisher) item.publisher = best.publisher;
      if (best.listPrice) item.listPrice = best.listPrice;
      applyBulkAutoPrice(item);
    } else {
      item.coverUrl = ""; item.coverTitle = ""; item.coverState = "none";
    }
  } catch (_) {
    item.coverUrl = ""; item.coverTitle = ""; item.coverState = "none";
  }
}
async function matchBulkCovers() {
  const token = ++bulkCoverToken;
  for (let i = 0; i < bulkItems.length; i += 1) {
    if (token !== bulkCoverToken) return;
    const item = bulkItems[i];
    if (item.done || !item.title.trim()) continue;
    patchBulkRow(i);
    await matchOneBulkCover(item);
    if (token !== bulkCoverToken) return;
    patchBulkRow(i);
    updateBulkCoverProgress();
  }
  updateBulkCoverProgress();
}
function bulkCoverStatusText(item) {
  if (item.done) return "등록 완료";
  if (item.coverState === "loading") return "카카오 책 검색으로 표지 찾는 중…";
  if (item.coverState === "found") return `표지 자동 매칭: ${item.coverTitle}`;
  if (!item.title.trim()) return "책 제목을 적으면 표지를 자동으로 찾아요";
  return "표지를 못 찾았어요 — 글자 표지로 올라가요";
}
function bulkPriceHint(item) {
  const rec = bulkRecommendedPrice(item);
  if (item.listPrice && rec) {
    const ratio = calcSuggestedRatio(item.grade, item.conditions).ratio;
    return `정가 ${won(item.listPrice)} · ${item.grade} 등급 ${ratio}% 추천 ${won(rec)}${item.priceAuto ? " · 추천가 적용 중" : " · 직접 입력한 가격"}`;
  }
  if (item.marketPrices.length) {
    return `장터 시세 ${won(Math.min(...item.marketPrices))}~${won(Math.max(...item.marketPrices))} 참고${item.priceAuto ? " · 시세 중간값 적용 중" : " · 직접 입력한 가격"}`;
  }
  return "정가를 모르니 가격을 직접 적어주세요";
}
function bulkThumbHTML(item) {
  /* 자동 매칭된 표지가 있을 때만 이미지를 보여준다. 예시 표지(SEED_COVERS)를 끌어오면
     매칭된 것처럼 보여 확인 단계에서 오해를 부르므로, 없으면 순수 CSS 표지로 둔다. */
  const title = item.title || "책 제목 미입력";
  return `<div class="cover cover-tone-${coverTone(title + item.course)}" aria-hidden="true">
      ${item.coverUrl ? `<img class="cover-img" src="${esc(item.coverUrl)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}
      <span class="cover-pub">${esc(item.course || "")}</span>
      <span class="cover-title">${esc(title)}</span>
      <span class="cover-foot"><span>배재북장</span><span class="cover-seal">중고</span></span>
    </div>`;
}
function bulkRowHTML(item, i) {
  const grades = ["최상", "상", "중", "하"].map((g) =>
    `<button class="bulk-grade ${item.grade === g ? "active" : ""}" type="button" data-bulk-grade="${i}" data-grade="${g}" aria-pressed="${item.grade === g}" ${item.done ? "disabled" : ""}>${g}</button>`).join("");
  const conds = CONDITIONS.map((c) => {
    const d = CONDITION_DELTA[c] || 0;
    return `<label class="check-pill bulk-cond"><input type="checkbox" data-bulk-cond="${i}" value="${esc(c)}" ${item.conditions.includes(c) ? "checked" : ""} ${item.done ? "disabled" : ""} /><span>${esc(c)}${d ? ` <em class="cond-delta ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}%</em>` : ""}</span></label>`;
  }).join("");
  const meta = [
    item.demandCount ? `🔥 찾는 사람 ${item.demandCount}명` : "아직 찾는 사람 없음",
    item.marketPrices.length ? `시세 ${won(Math.min(...item.marketPrices))}~${won(Math.max(...item.marketPrices))}` : "장터 매물 없음",
  ].join(" · ");
  return `<article class="bulk-row ${item.checked ? "" : "off"} ${item.done ? "done" : ""}" data-bulk-row="${i}">
    <div class="bulk-row-top">
      <label class="bulk-check"><input type="checkbox" data-bulk-check="${i}" ${item.checked ? "checked" : ""} ${item.done ? "disabled" : ""} /><span>${item.done ? "등록됨" : "등록"}</span></label>
      <div class="bulk-thumb" data-bulk-thumb>${bulkThumbHTML(item)}</div>
      <div class="bulk-fields">
        <label class="bulk-field">강의명<input type="text" data-bulk-field="course" data-bulk-idx="${i}" value="${esc(item.course)}" autocomplete="off" ${item.done ? "disabled" : ""} /></label>
        <label class="bulk-field">책 제목<input type="text" data-bulk-field="title" data-bulk-idx="${i}" value="${esc(item.title)}" placeholder="실제 책 제목 (강의명과 다를 수 있어요)" autocomplete="off" ${item.done ? "disabled" : ""} /></label>
        <p class="bulk-warn" data-bulk-title-warn ${item.title.trim() ? "hidden" : ""}>책 제목을 적어야 등록할 수 있어요. 강의명을 그대로 복사하지 마세요.</p>
        <p class="bulk-meta">${esc(meta)}</p>
      </div>
    </div>
    <div class="bulk-row-controls">
      <div class="bulk-grades" role="group" aria-label="${esc(item.course)} 상태 등급">${grades}</div>
      <label class="bulk-price">가격(원)<input type="number" inputmode="numeric" min="0" step="500" data-bulk-field="price" data-bulk-idx="${i}" value="${item.price === "" ? "" : esc(item.price)}" placeholder="직접 입력" ${item.done ? "disabled" : ""} /></label>
    </div>
    <p class="bulk-hint" data-bulk-price-hint>${esc(bulkPriceHint(item))}</p>
    <p class="bulk-cover-status" data-bulk-cover-status>${esc(bulkCoverStatusText(item))}${item.title.trim() && item.coverState !== "loading" && !item.done ? ` <button class="text-btn" type="button" data-bulk-cover-retry="${i}">표지 다시 찾기</button>` : ""}</p>
    <details class="bulk-conds"><summary>상태 항목 고르기 <small class="optional">선택 · 추천가에 반영</small></summary><div class="check-grid">${conds}</div></details>
    ${item.error ? `<p class="bulk-error">등록 실패: ${esc(item.error)} — 다시 시도할 수 있어요</p>` : ""}
  </article>`;
}
function bulkCheckedItems() { return bulkItems.filter((it) => it.checked && !it.done); }
function renderBulk() {
  const box = document.getElementById("bulkBox");
  if (!box) return;
  if (!bulkItems.length) { box.innerHTML = ""; return; }
  if (bulkStage === "confirm") { renderBulkConfirm(box); return; }
  if (bulkStage === "done") {
    const n = bulkItems.filter((it) => it.done).length;
    box.innerHTML = `<section class="bulk-panel" aria-label="일괄 등록 완료">
      <h3>한 번에 등록 완료 🎉</h3>
      <p class="bulk-lead">${n}권을 올렸어요. 장터에서 내 매물을 확인해보세요.</p>
      <button class="primary-btn full" type="button" data-bulk-go-market>장터에서 보기</button>
    </section>`;
    return;
  }
  const placeOpts = PLACES.map((p) => `<option ${p === bulkPlace ? "selected" : ""}>${esc(p)}</option>`).join("");
  box.innerHTML = `<section class="bulk-panel" aria-label="한 번에 등록하기">
    <h3>한 번에 등록하기</h3>
    <p class="bulk-lead">팔 책만 체크하고, 과목마다 상태와 가격만 정해주세요. 표지와 추천 가격은 자동으로 채워져요. 제목이 비었거나 틀린 책은 체크를 풀거나 고쳐주세요.</p>
    <div class="bulk-common">
      <label class="bulk-field">분류<select data-bulk-category>
        <option ${bulkCategory === "전공" ? "selected" : ""}>전공</option>
        <option ${bulkCategory === "교양" ? "selected" : ""}>교양</option></select></label>
      <label class="bulk-field">희망 지정 장소<select data-bulk-place>${placeOpts}</select></label>
    </div>
    <div class="bulk-tools">
      <span data-bulk-count></span>
      <button class="text-btn" type="button" data-bulk-select="all">모두 체크</button>
      <button class="text-btn" type="button" data-bulk-select="none">모두 해제</button>
    </div>
    <p class="bulk-cover-progress" data-bulk-cover-progress aria-live="polite"></p>
    ${bulkMsg ? `<div class="notice warn bulk-msg">${bulkMsg}</div>` : ""}
    <div class="bulk-rows">${bulkItems.map(bulkRowHTML).join("")}</div>
    <button class="primary-btn full" type="button" data-bulk-confirm></button>
    <p class="bulk-note">누르면 바로 올라가지 않아요. 등록 전 확인 화면에서 한 번 더 보여줘요.</p>
  </section>`;
  updateBulkFooter();
  updateBulkCoverProgress();
}
function updateBulkFooter() {
  const box = document.getElementById("bulkBox");
  if (!box) return;
  const n = bulkCheckedItems().length;
  const count = box.querySelector("[data-bulk-count]");
  if (count) count.textContent = `등록할 책 ${n}권 / 전체 ${bulkItems.length}권`;
  const btn = box.querySelector("[data-bulk-confirm]");
  if (btn) { btn.textContent = `등록 전 확인하기 (${n}권)`; btn.disabled = n === 0 || bulkBusy; }
}
function updateBulkCoverProgress() {
  const el = document.querySelector("[data-bulk-cover-progress]");
  if (!el) return;
  const loading = bulkItems.filter((it) => it.coverState === "loading").length;
  const found = bulkItems.filter((it) => it.coverState === "found").length;
  el.textContent = loading ? "표지를 자동으로 찾는 중이에요…" : found ? `표지 ${found}권을 자동으로 찾았어요` : "";
}
function patchBulkRow(i) {
  const item = bulkItems[i];
  const row = document.querySelector(`[data-bulk-row="${i}"]`);
  if (!item || !row) return;
  row.classList.toggle("off", !item.checked);
  row.classList.toggle("done", item.done);
  const thumb = row.querySelector("[data-bulk-thumb]");
  if (thumb) thumb.innerHTML = bulkThumbHTML(item);
  const status = row.querySelector("[data-bulk-cover-status]");
  if (status) status.innerHTML = `${esc(bulkCoverStatusText(item))}${item.title.trim() && item.coverState !== "loading" && !item.done ? ` <button class="text-btn" type="button" data-bulk-cover-retry="${i}">표지 다시 찾기</button>` : ""}`;
  const hint = row.querySelector("[data-bulk-price-hint]");
  if (hint) hint.textContent = bulkPriceHint(item);
  const priceInput = row.querySelector('[data-bulk-field="price"]');
  if (priceInput && document.activeElement !== priceInput) priceInput.value = item.price === "" ? "" : item.price;
  const warn = row.querySelector("[data-bulk-title-warn]");
  if (warn) warn.hidden = Boolean(item.title.trim());
  row.querySelectorAll("[data-bulk-grade]").forEach((b) => {
    const on = b.dataset.grade === item.grade;
    b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on));
  });
  updateBulkFooter();
}
function bulkValidate() {
  const items = bulkCheckedItems();
  const errors = [];
  if (!items.length) errors.push("등록할 책을 하나 이상 체크해주세요.");
  const seen = new Map();
  for (const it of items) {
    if (!it.course.trim()) errors.push("강의명이 빈 책이 있어요.");
    if (!it.title.trim()) errors.push(`「${it.course}」 책 제목이 비었어요. 실제 책 제목을 적거나 체크를 풀어주세요.`);
    if (!(Number(it.price) > 0)) errors.push(`「${it.title || it.course}」 가격을 적어주세요.`);
    const key = normName(it.course) + "|" + normName(it.title);
    if (it.title.trim() && seen.has(key)) errors.push(`「${it.title}」이(가) 두 번 체크돼 있어요. 하나만 남겨주세요.`);
    seen.set(key, it);
  }
  return { items, errors: [...new Set(errors)] };
}
function bulkWarnings(item) {
  const warns = [];
  if (!item.coverUrl) warns.push("표지를 못 찾아 글자 표지로 올라가요");
  if (item.listPrice && Number(item.price) > item.listPrice) warns.push(`정가(${won(item.listPrice)})보다 비싸요`);
  if (normName(item.title) === normName(item.course)) warns.push("책 제목이 강의명과 같아요 — 실제 제목이 맞는지 확인해주세요");
  const dup = listings.some((l) => l.seller_id === actor.id && l.status === "available"
    && normName(l.course) === normName(item.course) && normName(l.title) === normName(item.title));
  if (dup) warns.push("이미 같은 책 매물이 올라가 있어요");
  return warns;
}
function renderBulkConfirm(box) {
  const items = bulkCheckedItems();
  const total = items.reduce((s, it) => s + (Number(it.price) || 0), 0);
  box.innerHTML = `<section class="bulk-panel" aria-label="등록 전 확인">
    <h3>등록 전 확인 — ${items.length}권</h3>
    <p class="bulk-lead">아래 책이 실제로 가진 책과 같은지, 제목·상태·가격이 맞는지 확인해주세요. 틀린 책은 돌아가서 체크를 풀어주세요.</p>
    <div class="bulk-confirm-rows">${items.map((it) => {
      const warns = bulkWarnings(it);
      return `<div class="bulk-confirm-row">
        <div class="bulk-thumb">${bulkThumbHTML(it)}</div>
        <div class="bulk-confirm-main">
          <strong>${esc(it.title)}</strong>
          <span>${esc(it.course)} · ${esc(bulkCategory)} · 상태 ${esc(it.grade)}${it.conditions.length ? " · " + esc(it.conditions.join(", ")) : ""}</span>
          <span>${won(it.price)}${it.listPrice ? ` (정가 ${won(it.listPrice)})` : ""} · ${esc(bulkPlace)}</span>
          ${warns.map((w) => `<span class="bulk-warn">⚠ ${esc(w)}</span>`).join("")}
        </div>
      </div>`;
    }).join("")}</div>
    <p class="bulk-total">합계 ${won(total)} · ${items.length}권</p>
    <label class="bulk-agree"><input type="checkbox" data-bulk-agree /> 위 내용이 실제 가진 책과 같아요</label>
    <div class="bulk-confirm-btns">
      <button class="secondary-btn" type="button" data-bulk-back>돌아가서 고치기</button>
      <button class="primary-btn" type="button" data-bulk-register disabled>이대로 ${items.length}권 등록하기</button>
    </div>
  </section>`;
}
async function registerBulk(btn) {
  if (bulkBusy) return;
  const { items, errors } = bulkValidate();
  if (errors.length) { bulkStage = "edit"; bulkMsg = errors.map(esc).join("<br />"); renderBulk(); return; }
  if (!requireOnboarded("책 팔기")) return;
  bulkBusy = true;
  if (btn) setBusy(btn, true, "등록 중…");
  let ok = 0;
  const createdIds = [];
  for (const item of items) {
    const fields = {
      category: bulkCategory, course: item.course.trim(), title: item.title.trim(),
      edition: "", grade: item.grade, conditions: [...item.conditions], description: "",
      price: Number(item.price) || 0, list_price: item.listPrice || null,
      place: bulkPlace, seller_id: actor.id, seller_nickname: actor.nickname,
      seller_dept: actor.dept, seller_grade: actor.gradeYear,
      publisher: item.publisher.trim(), cover_url: item.coverUrl || null,
    };
    try {
      let row;
      try { row = await dbInsert("listings", { ...fields, seller_rating: null, status: "available" }); }
      catch (err) {
        if (!/publisher/.test(String((err && err.message) || err))) throw err;
        const { publisher, ...rest } = fields;
        row = await dbInsert("listings", { ...rest, seller_rating: null, status: "available" });
      }
      if (useSupabase && row) listings.unshift(row);
      if (row && row.id) createdIds.push(row.id);
      item.done = true; item.checked = false; item.error = ""; ok += 1;
    } catch (err) {
      console.error(err);
      item.error = "잠시 뒤 다시 시도해주세요";
    }
  }
  bulkBusy = false;
  const failed = bulkItems.filter((it) => !it.done && it.error);
  if (!failed.length && ok) {
    bulkStage = "done";
    toast(`${ok}권을 한 번에 올렸어요`);
  } else {
    bulkStage = "edit";
    bulkMsg = ok
      ? `${ok}권은 등록됐고, ${failed.length}권은 실패했어요. 실패한 책만 다시 시도할 수 있어요.`
      : "등록에 실패했어요. 잠시 뒤 다시 시도해주세요.";
    toast(bulkMsg);
  }
  createdIds.slice(0, 10).forEach((id) => window.BBM_PUSH?.notifyServer({ type: "want_match", listingId: id }));
  if (ok) window.BBM_PUSH?.maybePrompt("sell");
  renderBulk();
  document.getElementById("bulkBox")?.scrollIntoView({ behavior: "smooth", block: "start" });
  await refresh(true);
  renderBulk(); // refresh의 재렌더 뒤에도 일괄 등록 상태 유지
}
function initBulk() {
  const box = document.getElementById("bulkBox");
  if (!box) return;
  box.addEventListener("click", async (e) => {
    const gradeBtn = e.target.closest("[data-bulk-grade]");
    if (gradeBtn) {
      const i = Number(gradeBtn.dataset.bulkGrade);
      bulkItems[i].grade = gradeBtn.dataset.grade;
      applyBulkAutoPrice(bulkItems[i]);
      patchBulkRow(i);
      return;
    }
    const retry = e.target.closest("[data-bulk-cover-retry]");
    if (retry) {
      const i = Number(retry.dataset.bulkCoverRetry);
      bulkItems[i].coverState = "loading"; patchBulkRow(i);
      await matchOneBulkCover(bulkItems[i]);
      patchBulkRow(i); updateBulkCoverProgress();
      return;
    }
    const sel = e.target.closest("[data-bulk-select]");
    if (sel) {
      bulkItems.forEach((it) => { if (!it.done) it.checked = sel.dataset.bulkSelect === "all" && Boolean(it.title.trim()); });
      renderBulk();
      return;
    }
    if (e.target.closest("[data-bulk-confirm]")) {
      const { errors } = bulkValidate();
      if (errors.length) {
        bulkMsg = errors.map(esc).join("<br />");
        renderBulk();
        box.scrollIntoView({ behavior: "smooth", block: "start" });
        toast("확인할 내용이 있어요");
        return;
      }
      bulkMsg = ""; bulkStage = "confirm"; renderBulk();
      box.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (e.target.closest("[data-bulk-back]")) { bulkStage = "edit"; renderBulk(); return; }
    if (e.target.closest("[data-bulk-go-market]")) { switchTab("market"); return; }
    const reg = e.target.closest("[data-bulk-register]");
    if (reg) registerBulk(reg);
  });
  box.addEventListener("input", (e) => {
    const field = e.target.closest("[data-bulk-field]");
    if (!field) return;
    const i = Number(field.dataset.bulkIdx);
    const item = bulkItems[i];
    if (!item) return;
    if (field.dataset.bulkField === "price") {
      item.price = field.value === "" ? "" : Number(field.value);
      item.priceAuto = false; item.priceSource = "직접";
      const hint = box.querySelector(`[data-bulk-row="${i}"] [data-bulk-price-hint]`);
      if (hint) hint.textContent = bulkPriceHint(item);
    } else {
      item[field.dataset.bulkField] = field.value;
      if (field.dataset.bulkField === "title") {
        const warn = box.querySelector(`[data-bulk-row="${i}"] [data-bulk-title-warn]`);
        if (warn) warn.hidden = Boolean(item.title.trim());
      }
    }
  });
  box.addEventListener("change", async (e) => {
    const check = e.target.closest("[data-bulk-check]");
    if (check) {
      const i = Number(check.dataset.bulkCheck);
      bulkItems[i].checked = check.checked;
      patchBulkRow(i);
      return;
    }
    const cond = e.target.closest("[data-bulk-cond]");
    if (cond) {
      const i = Number(cond.dataset.bulkCond);
      const item = bulkItems[i];
      item.conditions = cond.checked
        ? [...new Set([...item.conditions, cond.value])]
        : item.conditions.filter((c) => c !== cond.value);
      applyBulkAutoPrice(item);
      patchBulkRow(i);
      return;
    }
    if (e.target.closest("[data-bulk-place]")) { bulkPlace = e.target.value; return; }
    if (e.target.closest("[data-bulk-category]")) { bulkCategory = e.target.value; return; }
    if (e.target.closest("[data-bulk-agree]")) {
      const reg = box.querySelector("[data-bulk-register]");
      if (reg) reg.disabled = !e.target.checked || bulkBusy;
      return;
    }
    const field = e.target.closest('[data-bulk-field="title"]');
    if (field) {
      const i = Number(field.dataset.bulkIdx);
      const item = bulkItems[i];
      if (item && item.title.trim() && item.coverState !== "found" && item.coverState !== "loading") {
        item.coverState = "loading"; patchBulkRow(i);
        await matchOneBulkCover(item);
        patchBulkRow(i); updateBulkCoverProgress();
      }
    }
  });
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
/* ---------- AI 가격 추천 ----------
   정가 × (등급 비율 + 상태 항목 가감) 으로 추천가를 실시간 계산한다.
   판매자가 가격을 직접 고치기 전까지는 판매 가격칸이 추천가를 따라 움직이고,
   빠르게(-10%p)/적정/천천히(+10%p) 선택도 상태 변경에 계속 반영된다. */
let priceAuto = true;      // 판매 가격칸이 추천가를 자동으로 따라가는 중인지
let priceOffset = 0;       // -10(빠르게 팔기) / 0(적정) / +10(천천히 팔기)
let shownSuggestPrice = 0; // 숫자 전환 애니메이션용 직전 표시값
function calcSuggestedRatio(gradeArg, conditionsArg) {
  const grade = gradeArg || sellChoice.grade || "상";
  const base = GRADE_RATIO[grade] ?? 60;
  const checked = conditionsArg || $$("#conditionChecks input:checked").map((c) => c.value);
  const parts = [`${grade} 등급 ${base}%`];
  let ratio = base;
  for (const c of CONDITIONS) {
    if (!checked.includes(c)) continue;
    /* '필기 있음'을 골랐으면 '한두 페이지 필기'는 이미 포함된 것으로 보고 중복 차감하지 않는다 */
    if (c === "한두 페이지 필기" && checked.includes("필기 있음")) continue;
    const d = CONDITION_DELTA[c] || 0;
    if (!d) continue;
    ratio += d;
    parts.push(`${c} ${d > 0 ? "+" : ""}${d}%`);
  }
  const clamped = Math.min(85, Math.max(15, ratio));
  return { grade, base, ratio: clamped, parts, clamped: clamped !== ratio };
}
const roundPrice = (n) => Math.max(500, Math.round(n / 100) * 100);
function animateSuggestPrice(el, to) {
  const from = shownSuggestPrice;
  shownSuggestPrice = to;
  if (!el) return;
  if (!from || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = won(to); return;
  }
  const start = performance.now(), dur = 320;
  const tick = (t) => {
    const p = Math.min(1, (t - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = won(Math.round((from + (to - from) * eased) / 100) * 100);
    if (p < 1 && shownSuggestPrice === to) requestAnimationFrame(tick);
    else el.textContent = won(to);
  };
  requestAnimationFrame(tick);
}
function updatePriceSuggest() {
  const box = document.getElementById("priceSuggest");
  if (!box) return;
  const f = $("#sellForm");
  const list = Number(fieldOf(f, "listPrice").value) || 0;
  const { ratio, parts, clamped } = calcSuggestedRatio();
  const course = String(fieldOf(f, "course").value).trim();
  const same = course
    ? listings.filter((l) => l.course === course && l.status === "available" && l.id !== editingListingId)
    : [];
  let marketLine = "";
  if (same.length) {
    const prices = same.map((l) => l.price).sort((a, b) => a - b);
    const avg = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
    marketLine = `<p class="ps-market">같은 강의 시세 참고: ${same.length}권 · ${won(prices[0])}~${won(prices[prices.length - 1])} · 평균 ${won(avg)}</p>`;
  }
  const reason = `${parts.join(" · ")} → 정가의 ${ratio}%${clamped ? " (범위 조정)" : ""}`;
  if (!list) {
    shownSuggestPrice = 0;
    box.innerHTML = `
      <div class="ps-head"><span class="ps-badge">AI 가격 추천</span><span class="ps-ratio">지금 상태면 정가의 ${ratio}%</span></div>
      <p class="ps-reason">${esc(reason)}</p>
      <p class="ps-empty">정가를 적으면 추천 가격이 바로 계산돼요. 모르겠으면 표지를 자동으로 찾아보세요. 정가까지 같이 채워져요.</p>
      <button class="secondary-btn ps-cover-btn" type="button" data-ps-cover>표지 찾아서 정가 채우기</button>
      ${marketLine}`;
    return;
  }
  const tiers = [
    { offset: -10, label: "빠르게 팔기" },
    { offset: 0, label: "적정 가격" },
    { offset: 10, label: "천천히 팔기" },
  ].map((t) => ({ ...t, ratio: Math.min(90, Math.max(10, ratio + t.offset)), price: roundPrice(list * Math.min(90, Math.max(10, ratio + t.offset)) / 100) }));
  const chosen = tiers.find((t) => t.offset === priceOffset) || tiers[1];
  if (priceAuto) {
    fieldOf(f, "price").value = chosen.price;
    updateSellProgress();
  }
  box.innerHTML = `
    <div class="ps-head"><span class="ps-badge">AI 가격 추천</span><span class="ps-ratio">정가의 ${chosen.ratio}%</span></div>
    <p class="ps-price" id="psPrice">${won(shownSuggestPrice || chosen.price)}</p>
    <p class="ps-reason">${esc(reason)}${priceOffset ? ` · ${chosen.label} ${priceOffset > 0 ? "+" : ""}${priceOffset}%` : ""}</p>
    <div class="ps-tiers" role="radiogroup" aria-label="추천 가격대">
      ${tiers.map((t) => `
        <button class="ps-tier ${priceAuto && t.offset === priceOffset ? "active" : ""}" type="button" role="radio"
          aria-checked="${priceAuto && t.offset === priceOffset}" data-ps-offset="${t.offset}">
          <span>${t.label}</span><strong>${won(t.price)}</strong>
        </button>`).join("")}
    </div>
    ${priceAuto
      ? `<p class="ps-note">상태를 바꾸면 추천 가격과 판매 가격이 같이 움직여요. 직접 고치고 싶으면 위 판매 가격칸에 입력하세요.</p>`
      : `<p class="ps-note">직접 정한 가격이에요. 추천 가격으로 되돌리려면 위 가격대 중 하나를 눌러주세요.</p>`}
    ${marketLine}`;
  animateSuggestPrice(document.getElementById("psPrice"), chosen.price);
}
/* 기존 호출부 호환 */
function updatePriceGuide() { updatePriceSuggest(); }
function updateSellProgress() {
  const f = $("#sellForm");
  const required = ["course", "title", "price"];
  const filled = required.filter((n) => String(fieldOf(f, n).value).trim()).length;
  $("#sellProgress").textContent = `필수 ${filled}/${required.length} 입력`;
  const price = Number(fieldOf(f, "price").value) || 0;
  const list = Number(fieldOf(f, "listPrice").value) || 0;
  const preview = $("#pricePreview");
  if (price && list > price) preview.textContent = `정가 대비 ${Math.round((1 - price / list) * 100)}% 할인으로 표시돼요`;
  else if (price) preview.textContent = `${won(price)}에 올려요`;
  else preview.textContent = "";
}
/* 판매 폼: 필수(강의명·책제목·상태·가격)만 먼저 보이고 나머지는 접어 둔다 */
function setSellMore(open) {
  const box = document.getElementById("sellMore");
  const btn = document.getElementById("sellMoreToggle");
  if (!box || !btn) return;
  box.classList.toggle("hidden", !open);
  btn.classList.toggle("open", open);
  btn.setAttribute("aria-expanded", String(open));
}
function initSellMore() {
  const btn = document.getElementById("sellMoreToggle");
  if (!btn) return;
  btn.addEventListener("click", () => setSellMore(document.getElementById("sellMore").classList.contains("hidden")));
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
  renderQuickRow();
  $("#quickRow").addEventListener("click", (e) => {
    const b = e.target.closest("[data-quick]");
    if (!b) return;
    query = b.dataset.quick;
    $("#searchInput").value = query;
    $("#clearSearchBtn").classList.remove("hidden");
    switchTab("market"); renderMarket();
  });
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
  const notifyBtn = document.getElementById("notifyBtn");
  if (notifyBtn) notifyBtn.addEventListener("click", openNotifications);
  $("#newWantBtn").addEventListener("click", () => openWantForm());
  initScan();
  initSellScan();
  initBulk();
  initSellMore();

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-push-enable]")) {
      window.BBM_PUSH?.enable().then(() => {
        if (!$("#overlay").classList.contains("hidden")) {
          if ($("#sheetTitle").textContent === "알림") openNotifications();
          else if ($("#sheetTitle").textContent === "내 정보") openProfile();
        }
      });
      return;
    }
    const fav = e.target.closest("[data-fav]");
    if (fav) {
      e.stopPropagation();
      const id = fav.dataset.fav;
      if (favorites.has(id)) { favorites.delete(id); toast("찜을 해제했어요"); }
      else { favorites.add(id); toast("찜했어요"); }
      localStorage.setItem("bbm_favs", JSON.stringify([...favorites]));
      if (useSupabase) {
        if (favorites.has(id)) sb.from("favorites").insert({ user_id: actor.id, listing_id: id }).then(() => {}, () => {});
        else sb.from("favorites").delete().eq("user_id", actor.id).eq("listing_id", id).then(() => {}, () => {});
      }
      renderAll();
      if (!$("#overlay").classList.contains("hidden") && $("#sheetTitle").textContent === "매물 상세") openListing(id);
      return;
    }
    const interest = e.target.closest("[data-interest]");
    if (interest) {
      const v = interest.dataset.interest;
      actor.interests = actor.interests.includes(v) ? actor.interests.filter((x) => x !== v) : [...actor.interests, v];
      saveActor(); syncProfile(); renderAll();
      return;
    }
    const copyBtn = e.target.closest("[data-copy-account]");
    if (copyBtn) {
      const num = copyBtn.dataset.copyAccount;
      if (navigator.clipboard) navigator.clipboard.writeText(num).then(() => toast("계좌번호를 복사했어요")).catch(() => toast(num));
      else toast(num);
      return;
    }
    const editBtn = e.target.closest("[data-edit-listing]");
    if (editBtn) return startEditListing(editBtn.dataset.editListing);
    const soldBtn = e.target.closest("[data-sold-listing]");
    if (soldBtn) return toggleSoldListing(soldBtn.dataset.soldListing);
    const delBtn = e.target.closest("[data-delete-listing]");
    if (delBtn) return deleteListing(delBtn.dataset.deleteListing);
    const reportBtn = e.target.closest("[data-report-listing]");
    if (reportBtn) return openReportForm(reportBtn.dataset.reportListing);
    const buy = e.target.closest("[data-buy]");
    if (buy) return openBuyForm(buy.dataset.buy);
    const trade = e.target.closest("[data-open-trade]");
    if (trade) return openTrade(trade.dataset.openTrade);
    if (e.target.closest("[data-close-sheet]")) { closeSheet(); return; }
    if (e.target.closest("[data-go-trades]")) { closeSheet(); return switchTab("trades"); }
    if (e.target.closest("[data-go-sell-scan]")) {
      switchTab("sell");
      document.getElementById("sellScanCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (e.target.closest("[data-go-scan]")) {
      switchTab("market");
      document.getElementById("scanCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (e.target.closest("[data-go-sell]")) return switchTab("sell");
    if (e.target.closest("[data-want-from-search]")) return openWantAlert({ course: query, title: query });
    const wantSell = e.target.closest("[data-want-sell]");
    if (wantSell) {
      const w = wants.find((x) => x.id === wantSell.dataset.wantSell);
      switchTab("sell");
      if (w) {
        const f = $("#sellForm");
        fieldOf(f, "course").value = w.course; fieldOf(f, "title").value = w.title;
        if (w.max_price) { fieldOf(f, "price").value = w.max_price; priceAuto = false; }
        updateSellProgress(); updatePriceSuggest();
      }
      toast("구해요 책 정보를 채워뒀어요");
      return;
    }
    const card = e.target.closest("[data-open-listing]");
    if (card) openListing(card.dataset.openListing);
  });

  /* 책 팔기 폼 */
  $("#conditionChecks").innerHTML = CONDITIONS.map((c) => {
    const d = CONDITION_DELTA[c] || 0;
    const delta = d ? ` <em class="cond-delta ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}%</em>` : "";
    return `<label class="check-pill"><input type="checkbox" name="conditions" value="${esc(c)}" /><span>${esc(c)}${delta}</span></label>`;
  }).join("");
  $("#placeChoices").innerHTML = PLACES.map((p, i) =>
    `<button class="choice ${i === 0 ? "active" : ""}" data-value="${esc(p)}" type="button" role="radio" aria-checked="${i === 0}">${esc(p)}</button>`).join("");
  bindChoiceRow("categoryChoices", "category");
  bindChoiceRow("gradeChoices", "grade", updatePriceSuggest);
  bindChoiceRow("placeChoices", "place");
  const sellForm = $("#sellForm");
  $("#coverSearchBtn").addEventListener("click", onCoverSearch);
  $("#coverCandidates").addEventListener("click", (e) => {
    if (e.target.closest("[data-cover-more]")) { coverShowAll = true; renderCoverCandidates(); return; }
    if (e.target.closest("[data-cover-less]")) { coverShowAll = false; renderCoverCandidates(); return; }
    const b = e.target.closest("[data-cover-idx]");
    if (b) pickCover(coverCandidates[Number(b.dataset.coverIdx)]);
  });
  $("#coverClearBtn").addEventListener("click", clearCover);
  sellForm.addEventListener("input", (e) => {
    /* 판매 가격을 직접 입력하면 자동 추천 따라가기를 멈춘다 (추천 자체는 계속 갱신) */
    if (e.target && e.target.name === "price") priceAuto = false;
    updateSellProgress(); updatePriceSuggest();
  });
  $("#priceSuggest").addEventListener("click", (e) => {
    if (e.target.closest("[data-ps-cover]")) {
      setSellMore(true);
      $("#coverSearchBtn").scrollIntoView({ behavior: "smooth", block: "center" });
      onCoverSearch();
      return;
    }
    const tier = e.target.closest("[data-ps-offset]");
    if (tier) {
      priceOffset = Number(tier.dataset.psOffset) || 0;
      priceAuto = true;
      updatePriceSuggest();
    }
  });
  updateSellProgress(); updatePriceSuggest();

  sellForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!requireOnboarded("책 팔기")) return;
    const required = ["course", "title", "price"];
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
      const photoFile = fd.get("photo");
      const photoUrl = photoFile && photoFile.size ? await compressPhoto(photoFile) : "";
      const fields = {
        category: sellChoice.category, course: String(fd.get("course")).trim(),
        title: String(fd.get("title")).trim(), edition: String(fd.get("edition") || "").trim(),
        grade: sellChoice.grade, conditions: fd.getAll("conditions").map(String),
        description: String(fd.get("description") || "").trim(),
        price: Number(fd.get("price")) || 0, list_price: Number(fd.get("listPrice")) || null,
        place: sellChoice.place, seller_id: actor.id, seller_nickname: actor.nickname,
        seller_dept: actor.dept, seller_grade: actor.gradeYear,
        publisher: String(fd.get("publisher") || "").trim(),
        cover_url: selectedCover ? selectedCover.url : null,
        ...(photoUrl ? { photo_url: photoUrl } : {}),
      };
      /* publisher 컬럼이 아직 DB에 없으면 그 필드만 빼고 다시 시도 (등록 자체는 막지 않음) */
      const withoutPublisher = async (fn) => {
        try { return await fn(fields); }
        catch (err) {
          if (!/publisher/.test(String((err && err.message) || err))) throw err;
          const { publisher, ...rest } = fields;
          return fn(rest);
        }
      };
      if (editingListingId) {
        await withoutPublisher((flds) => dbUpdate("listings", editingListingId, flds));
        const target = listings.find((x) => x.id === editingListingId);
        if (target) Object.assign(target, fields);
        editingListingId = null;
        $("#sellSubmit").textContent = "매물 올리기";
        toast("매물을 수정했어요");
      } else {
        const row = await withoutPublisher((flds) => dbInsert("listings", { ...flds, seller_rating: null, status: "available" }));
        if (useSupabase) listings.unshift(row);
        if (row && row.id) window.BBM_PUSH?.notifyServer({ type: "want_match", listingId: row.id });
        toast("매물을 올렸어요");
        window.BBM_PUSH?.maybePrompt("sell");
      }
      sellForm.reset();
      clearCover();
      setSellMore(false);
      priceAuto = true; priceOffset = 0; shownSuggestPrice = 0;
      updateSellProgress(); updatePriceSuggest();
      switchTab("market"); await refresh(true);
    } catch (err) {
      console.error(err);
      toast("등록에 실패했어요. 잠시 뒤 다시 시도해주세요");
    } finally { setBusy(btn, false); }
  });

  if (useSupabase) {
    setInterval(async () => {
      if ($("#overlay").classList.contains("hidden")) { await loadAll().catch(() => {}); renderAll(); }
    }, 20000);
  }
}

/* 푸시 알림을 눌러 들어온 경우 해당 거래방/매물을 바로 연다 */
async function openFromPushUrl(url) {
  try {
    const params = new URL(url, location.origin).searchParams;
    const tradeId = params.get("trade");
    const listingId = params.get("listing");
    if (!tradeId && !listingId) return;
    if (tradeId && !requests.some((r) => r.id === tradeId)) await refresh(true);
    if (tradeId) openTrade(tradeId);
    else if (listingId) openListing(listingId);
  } catch (e) { console.error(e); }
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data && e.data.type === "bbm-open") openFromPushUrl(e.data.url);
  });
}

(async function init() {
  initEvents();
  initOnboarding();
  renderProfileBtn();
  $("#listingList").innerHTML = `<p class="small-text" style="padding:24px 4px">매물을 불러오는 중…</p>`;
  await refresh(true);
  if (location.search) {
    const url = location.pathname + location.search;
    history.replaceState(null, "", location.pathname);
    openFromPushUrl(url);
  }
})();
