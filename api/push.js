/* 배재북장 웹푸시 — 구독 저장 + 발송 (Vercel 서버리스 함수)
   의존성 없이 Node 내장 crypto로 Web Push 프로토콜을 직접 구현한다.
   - VAPID(RFC 8292): ES256 JWT 서명. 비공개키는 Vercel 환경변수 VAPID_PRIVATE_KEY 에만 둔다.
   - 메시지 암호화(RFC 8291 aes128gcm): ECDH(P-256) + HKDF-SHA256 + AES-128-GCM.
     구현은 RFC 8291 §5 예제 벡터로 검증했다.
   - 구독은 Supabase push_subscriptions 테이블에 저장한다 (supabase/schema.sql).
     테이블이 아직 없으면 503 { error: "no-table" } 을 돌려주고 사이트는 그대로 동작한다.

   남용 방지: 클라이언트가 "누구에게 보내달라"고 직접 지정하지 않는다.
   이벤트 종류와 id만 보내면, 서버가 Supabase에서 실제 행을 조회해
   (1) 보낸 사람이 그 거래/매물의 당사자인지, (2) 방금 일어난 일인지 확인한 뒤
   상대 actor의 구독으로만, 서버가 만든 문구로 발송한다. */
const crypto = require("crypto");

/* Supabase 접속 정보: 환경변수가 있으면 그걸, 없으면 config.js의 공개값(publishable 키)을 쓴다 */
const SUPABASE_URL = process.env.SUPABASE_URL || "https://kellpjxhmgfroybqfays.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_WKXwmOhMHQQZwMJTR_iNOQ_WolGMUGZ";
const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "https://baejae-book-market.vercel.app";

const FRESH_MS = 15 * 60 * 1000; /* 이벤트 발생 후 이 시간 안에만 발송 (재전송/스팸 방지) */
const seen = new Map();          /* dedupe: 같은 이벤트 중복 발송 방지 (인스턴스 내 best-effort) */
const rate = new Map();          /* actor별 호출 횟수 제한 (인스턴스 내 best-effort) */

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const fromB64url = (s) => Buffer.from(String(s || ""), "base64url");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();
/* HKDF-Expand 한 블록이면 충분한 길이(<=32)만 쓴다 */
const hkdfExpand = (prk, info, len) => hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, len);

/* ---------- RFC 8291 메시지 암호화 ---------- */
function encryptPayload(plaintext, uaPublic, authSecret, opts = {}) {
  const ecdh = crypto.createECDH("prime256v1");
  if (opts.ephemeralPrivate) ecdh.setPrivateKey(opts.ephemeralPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, "uncompressed"); /* 65바이트 0x04||x||y */
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = opts.salt || crypto.randomBytes(16);

  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = hkdfExpand(prkKey, keyInfo, 32);
  const prk = hmac(salt, ikm);
  const cek = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12);

  const record = Buffer.concat([Buffer.from(plaintext, "utf8"), Buffer.from([2])]); /* 마지막 레코드 표시 0x02 */
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ciphertext]);
}

/* ---------- RFC 8292 VAPID ---------- */
function vapidAuthHeader(endpoint) {
  const aud = new URL(endpoint).origin;
  const header = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64url(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUBJECT,
  }));
  const pub = fromB64url(VAPID_PUBLIC);
  const key = crypto.createPrivateKey({
    key: {
      kty: "EC", crv: "P-256",
      x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)),
      d: VAPID_PRIVATE,
    },
    format: "jwk",
  });
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${VAPID_PUBLIC}`;
}

async function sendPush(sub, payload, topic) {
  const body = encryptPayload(JSON.stringify(payload), fromB64url(sub.p256dh), fromB64url(sub.auth));
  const headers = {
    Authorization: vapidAuthHeader(sub.endpoint),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: "86400",
    Urgency: payload.urgency || "high",
  };
  if (topic) headers.Topic = topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const r = await fetch(sub.endpoint, { method: "POST", headers, body });
  return r.status;
}

/* ---------- Supabase REST ---------- */
async function sbFetch(path, options = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: r.status, json };
}
const sbSelect = async (path) => {
  const { status, json } = await sbFetch(path);
  if (status >= 400) {
    const err = new Error(`supabase ${status}`);
    err.code = json && json.code;
    err.status = status;
    throw err;
  }
  return json || [];
};
const isNoTable = (e) => e && (e.code === "PGRST205" || e.status === 404);
const one = async (table, id) =>
  (await sbSelect(`${table}?id=eq.${encodeURIComponent(id)}&select=*&limit=1`))[0] || null;

async function subscriptionsFor(actorIds) {
  const ids = [...new Set(actorIds.filter(Boolean))];
  if (!ids.length) return [];
  const list = ids.map((id) => `"${String(id).replace(/"/g, "")}"`).join(",");
  return sbSelect(`push_subscriptions?actor_id=in.(${encodeURIComponent(list)})&select=*`);
}

async function deliver(actorIds, payload, topic) {
  const subs = await subscriptionsFor(actorIds);
  let sent = 0;
  for (const sub of subs) {
    try {
      const status = await sendPush(sub, payload, topic);
      if (status >= 200 && status < 300) sent += 1;
      else if (status === 404 || status === 410) {
        /* 만료된 구독 정리 */
        await sbFetch(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" }).catch(() => {});
      }
    } catch (e) { console.error("push send failed", e && e.message); }
  }
  return { targets: subs.length, sent };
}

/* ---------- 검증 도우미 ---------- */
const fresh = (iso) => {
  const t = new Date(iso || 0).getTime();
  return !isNaN(t) && Date.now() - t < FRESH_MS && t - Date.now() < 5 * 60 * 1000;
};
function dedupe(key) {
  const now = Date.now();
  for (const [k, t] of seen) if (now - t > 10 * 60 * 1000) seen.delete(k);
  if (seen.has(key)) return false;
  seen.set(key, now);
  return true;
}
function rateOk(actorId) {
  const now = Date.now();
  const arr = (rate.get(actorId) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  rate.set(actorId, arr);
  return arr.length <= 60;
}
const won = (n) => Number(n || 0).toLocaleString("ko-KR") + "원";
const norm = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();

const STATUS_PUSH = {
  accepted: ["판매자가 수락했어요", "거래방에서 계좌 안내를 확인하고 이체해주세요"],
  paid: ["구매자가 이체했어요", "입금을 확인하고 지정 장소에 책을 놔둬주세요"],
  dropped: ["책을 놔뒀어요", "지정 장소에서 가져간 뒤 수령 완료를 눌러주세요"],
  completed: ["거래가 완료됐어요", "수령이 확인됐어요"],
  cancelled: ["거래가 취소됐어요", "매물은 다시 판매 중이에요"],
  disputed: ["문제가 신고됐어요", "거래가 중단됐어요. 거래방 채팅으로 협의해주세요"],
  refunded: ["거래가 중단됐어요", "판매자가 직접 환불했어요"],
};

/* ---------- 이벤트 처리: 서버가 행을 조회해 검증하고 문구를 만든다 ---------- */
async function handleNotify(body) {
  const { type, actorId } = body;
  if (!actorId || typeof actorId !== "string") return [400, { error: "bad-actor" }];
  if (!rateOk(actorId)) return [429, { error: "rate" }];

  if (type === "request_created") {
    const r = await one("requests", body.requestId);
    if (!r) return [404, { error: "no-request" }];
    if (r.buyer_id !== actorId) return [403, { error: "not-buyer" }];
    if (!fresh(r.created_at)) return [200, { skipped: "stale" }];
    if (!dedupe(`rc:${r.id}`)) return [200, { skipped: "dup" }];
    const out = await deliver([r.seller_id], {
      title: "구매 신청이 도착했어요",
      body: `${r.listing_title || "책"} · 제안가 ${won(r.offer_price)} · 수락 기한 24시간`,
      url: `/?trade=${r.id}`, tag: `trade-${r.id}`,
    }, r.id);
    return [200, out];
  }

  if (type === "request_status") {
    const r = await one("requests", body.requestId);
    if (!r) return [404, { error: "no-request" }];
    if (r.buyer_id !== actorId && r.seller_id !== actorId) return [403, { error: "not-party" }];
    const text = STATUS_PUSH[r.status];
    if (!text) return [200, { skipped: "status" }];
    if (!fresh(r.updated_at || r.created_at)) return [200, { skipped: "stale" }];
    if (!dedupe(`rs:${r.id}:${r.status}`)) return [200, { skipped: "dup" }];
    const other = r.buyer_id === actorId ? r.seller_id : r.buyer_id;
    const out = await deliver([other], {
      title: text[0],
      body: `${r.listing_title || "책"} · ${text[1]}`,
      url: `/?trade=${r.id}`, tag: `trade-${r.id}`,
    }, r.id);
    return [200, out];
  }

  if (type === "message") {
    const m = await one("messages", body.messageId);
    if (!m) return [404, { error: "no-message" }];
    if (m.sender_id !== actorId || m.is_system) return [403, { error: "not-sender" }];
    if (!fresh(m.created_at)) return [200, { skipped: "stale" }];
    if (!dedupe(`msg:${m.id}`)) return [200, { skipped: "dup" }];
    const r = await one("requests", m.request_id);
    if (!r) return [404, { error: "no-request" }];
    const other = r.buyer_id === actorId ? r.seller_id : r.buyer_id;
    /* 계좌번호는 푸시 미리보기에 싣지 않는다 */
    const preview = /^계좌 안내/.test(m.body)
      ? "계좌 안내가 도착했어요. 거래방에서 확인하세요"
      : String(m.body).slice(0, 90);
    const out = await deliver([other], {
      title: `${m.sender_nickname || "상대"}님의 메시지`,
      body: preview,
      url: `/?trade=${r.id}`, tag: `trade-${r.id}`,
    }, r.id);
    return [200, out];
  }

  if (type === "want_match") {
    const l = await one("listings", body.listingId);
    if (!l) return [404, { error: "no-listing" }];
    if (l.seller_id !== actorId) return [403, { error: "not-seller" }];
    if (l.is_example || l.status !== "available") return [200, { skipped: "listing" }];
    if (!fresh(l.created_at)) return [200, { skipped: "stale" }];
    if (!dedupe(`wm:${l.id}`)) return [200, { skipped: "dup" }];
    const wants = await sbSelect("wants?select=*&order=created_at.desc&limit=200");
    const course = norm(l.course), title = norm(l.title);
    const matched = wants.filter((w) => {
      if (w.is_example || w.buyer_id === actorId) return false;
      if (w.max_price != null && Number(l.price) > Number(w.max_price)) return false;
      const wc = norm(w.course), wt = norm(w.title);
      return (wc && (course.includes(wc) || wc.includes(course)))
        || (wt && (title.includes(wt) || wt.includes(title)));
    }).slice(0, 20);
    if (!matched.length) return [200, { targets: 0, sent: 0, matched: 0 }];
    const out = await deliver(matched.map((w) => w.buyer_id), {
      title: "구해요 책이 올라왔어요",
      body: `${l.title} · ${l.course} · ${won(l.price)}`,
      url: `/?listing=${l.id}`, tag: `listing-${l.id}`, urgency: "normal",
    }, l.id);
    return [200, { ...out, matched: matched.length }];
  }

  return [400, { error: "bad-type" }];
}

module.exports = async (req, res) => {
  const configured = Boolean(VAPID_PUBLIC && VAPID_PRIVATE);
  if (req.method === "GET") {
    res.status(200).json({ ok: true, configured, publicKey: VAPID_PUBLIC || null });
    return;
  }
  if (req.method !== "POST") { res.status(405).json({ error: "method" }); return; }
  if (!configured) { res.status(503).json({ error: "no-vapid" }); return; }

  /* 다른 사이트에서 이 함수를 호출하는 것 방지 (브라우저 요청 기준) */
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) { res.status(403).json({ error: "origin" }); return; }
    } catch (_) { res.status(403).json({ error: "origin" }); return; }
  }

  const body = req.body || {};
  try {
    if (body.action === "subscribe") {
      const sub = body.subscription || {};
      const keys = sub.keys || {};
      if (!body.actorId || typeof sub.endpoint !== "string" || !sub.endpoint.startsWith("https://")
        || sub.endpoint.length > 1000
        || fromB64url(keys.p256dh).length !== 65 || fromB64url(keys.auth).length < 16) {
        res.status(400).json({ error: "bad-subscription" }); return;
      }
      const { status, json } = await sbFetch("push_subscriptions?on_conflict=endpoint", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          actor_id: String(body.actorId),
          endpoint: sub.endpoint,
          p256dh: keys.p256dh,
          auth: keys.auth,
          user_agent: String(req.headers["user-agent"] || "").slice(0, 200),
          updated_at: new Date().toISOString(),
        }),
      });
      if (status >= 400) {
        if (json && json.code === "PGRST205") { res.status(503).json({ error: "no-table" }); return; }
        res.status(502).json({ error: "save-failed", status }); return;
      }
      res.status(200).json({ ok: true });
      return;
    }

    if (body.action === "unsubscribe") {
      if (!body.endpoint) { res.status(400).json({ error: "bad-endpoint" }); return; }
      await sbFetch(`push_subscriptions?endpoint=eq.${encodeURIComponent(body.endpoint)}`, { method: "DELETE" });
      res.status(200).json({ ok: true });
      return;
    }

    if (body.action === "notify") {
      const [status, out] = await handleNotify(body);
      res.status(status).json(out);
      return;
    }

    res.status(400).json({ error: "bad-action" });
  } catch (e) {
    if (isNoTable(e)) { res.status(503).json({ error: "no-table" }); return; }
    console.error(e);
    res.status(502).json({ error: "push-failed" });
  }
};

/* 테스트용 (순수 함수라 노출돼도 안전) */
module.exports._test = { encryptPayload, vapidAuthHeader };
