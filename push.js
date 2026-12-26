/* 배재북장 웹푸시 — 구독 + 권한 요청 UX
   - 권한은 거래를 시작하는 맥락(구매 신청/매물 등록/구해요)에서만, 자체 카드로 먼저 묻는다.
   - 아이폰은 홈 화면에 추가한 PWA에서만 푸시가 가능해서, 그 경우엔 안내만 보여준다.
   - 구독 저장이 실패해도(테이블 미생성 등) 사이트 동작에는 영향이 없다. */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG || {};
  const PUBLIC_KEY = cfg.vapidPublicKey || "";
  const DISMISS_KEY = "bbm_push_dismissed_at";
  const SYNC_KEY = "bbm_push_synced"; /* 마지막으로 서버에 저장한 endpoint+actor */
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const supported =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  function actorId() {
    try {
      const saved = JSON.parse(localStorage.getItem("bbm_actor") || "null");
      return saved && saved.id ? saved.id : null;
    } catch (_) { return null; }
  }
  function toast(msg) {
    if (typeof window.toast === "function") window.toast(msg);
  }
  function urlBase64ToUint8Array(base64) {
    const padding = "=".repeat((4 - (base64.length % 4)) % 4);
    const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  /* 상태: unsupported | ios-install | denied | granted | default */
  function status() {
    if (!supported) return isIOS && !isStandalone ? "ios-install" : "unsupported";
    return Notification.permission; /* granted | denied | default */
  }

  async function ensureSubscription() {
    if (!supported || !PUBLIC_KEY || Notification.permission !== "granted") return false;
    const id = actorId();
    if (!id) return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(PUBLIC_KEY),
        });
      }
      const syncMark = id + "|" + sub.endpoint;
      try { if (localStorage.getItem(SYNC_KEY) === syncMark) return true; } catch (_) {}
      const r = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "subscribe", actorId: id, subscription: sub.toJSON() }),
      });
      if (r.ok) {
        try { localStorage.setItem(SYNC_KEY, syncMark); } catch (_) {}
        return true;
      }
      /* 테이블이 아직 없으면 다음 방문/다음 거래 때 다시 시도한다 */
      return false;
    } catch (e) {
      console.error("push subscribe failed", e);
      return false;
    }
  }

  async function enable() {
    if (status() === "ios-install") {
      toast("아이폰은 공유 버튼 → “홈 화면에 추가” 후, 그 앱에서 알림을 켤 수 있어요");
      return false;
    }
    if (!supported) { toast("이 브라우저는 폰 알림을 지원하지 않아요"); return false; }
    let permission = Notification.permission;
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission === "denied") {
      toast("알림이 차단돼 있어요. 브라우저 설정에서 배재북장 알림을 허용해주세요");
      return false;
    }
    const ok = await ensureSubscription();
    toast(ok
      ? "폰 알림을 켰어요. 거래 소식을 바로 알려드릴게요"
      : "알림 권한은 켰어요. 구독 저장이 끝나면 소식이 오기 시작해요");
    return true;
  }

  /* 서버에 이벤트 알림 요청 (실패해도 조용히 넘어간다) */
  function notifyServer(payload) {
    const id = actorId();
    if (!id || !payload || !payload.type) return;
    try {
      fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "notify", actorId: id, ...payload }),
        keepalive: true,
      }).catch(() => {});
    } catch (_) {}
  }

  const REASONS = {
    buy: "판매자가 수락하면 폰으로 바로 알려드릴까요?",
    sell: "구매 신청이 오면 폰으로 바로 알려드릴까요?",
    want: "구해요 책이 올라오면 폰으로 바로 알려드릴까요?",
  };

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (_) {}
    const el = document.getElementById("pushCard");
    if (el) el.remove();
  }
  function recentlyDismissed() {
    try {
      const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return t && Date.now() - t < 7 * 24 * 3600 * 1000;
    } catch (_) { return false; }
  }

  function showCard(reason) {
    if (document.getElementById("pushCard")) return;
    const iosGuide = status() === "ios-install";
    const card = document.createElement("div");
    card.id = "pushCard";
    card.className = "push-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "폰 알림 안내");
    card.innerHTML =
      '<img src="/api/icon?size=192" alt="" width="40" height="40" />' +
      '<div class="install-text"><b>거래 소식, 놓치지 않게</b><span>' +
      (iosGuide
        ? "아이폰은 홈 화면에 추가한 배재북장에서만 폰 알림을 받을 수 있어요. 공유 버튼 → “홈 화면에 추가”를 눌러주세요."
        : (REASONS[reason] || REASONS.buy) + " 구매 신청·수락·채팅 소식이 와요.") +
      "</span></div>" +
      (iosGuide
        ? '<button type="button" class="install-btn" id="pushCardOk">알겠어요</button>'
        : '<button type="button" class="install-btn" id="pushCardOn">알림 켜기</button>') +
      '<button type="button" class="install-close" id="pushCardClose" aria-label="닫기">×</button>';
    document.body.appendChild(card);
    document.getElementById("pushCardClose").addEventListener("click", dismiss);
    const okBtn = document.getElementById("pushCardOk");
    if (okBtn) okBtn.addEventListener("click", dismiss);
    const onBtn = document.getElementById("pushCardOn");
    if (onBtn) onBtn.addEventListener("click", async () => {
      card.remove();
      await enable();
    });
  }

  /* 거래 맥락에서만 조용히 제안한다. 시트(거래방 등)가 열려 있으면 닫힐 때까지 기다린다. */
  function maybePrompt(reason, tries) {
    const st = status();
    if (st === "granted") { ensureSubscription(); return; }
    if (st === "denied" || st === "unsupported") return;
    if (!PUBLIC_KEY || recentlyDismissed()) return;
    const overlay = document.getElementById("overlay");
    const sheetOpen = overlay && !overlay.classList.contains("hidden");
    if (sheetOpen) {
      if ((tries || 0) < 12) setTimeout(() => maybePrompt(reason, (tries || 0) + 1), 2500);
      return;
    }
    setTimeout(() => showCard(reason), 600);
  }

  /* 알림/내 정보 화면에 넣을 상태 안내 HTML */
  function statusHTML() {
    const st = status();
    if (st === "granted") {
      return '<div class="info-card push-status"><strong>폰 알림 켜짐</strong>' +
        '<p class="small-text">구매 신청·수락·채팅·구해요 매칭 소식을 폰으로 받아요.</p></div>';
    }
    if (st === "ios-install") {
      return '<div class="info-card push-status"><strong>폰 알림</strong>' +
        '<p class="small-text">아이폰은 홈 화면에 추가한 배재북장에서만 폰 알림을 받을 수 있어요. ' +
        '공유 버튼 → “홈 화면에 추가” 후 그 앱에서 열어주세요.</p></div>';
    }
    if (st === "denied") {
      return '<div class="info-card push-status"><strong>폰 알림 차단됨</strong>' +
        '<p class="small-text">브라우저 설정에서 배재북장 알림을 허용하면 거래 소식을 폰으로 받을 수 있어요.</p></div>';
    }
    if (st === "unsupported") return "";
    return '<div class="info-card push-status"><strong>폰 알림</strong>' +
      '<p class="small-text">구매 신청·수락·채팅 소식을 폰으로 바로 받아보세요.</p>' +
      '<div class="card-actions"><button class="primary-btn" type="button" data-push-enable>폰 알림 켜기</button></div></div>';
  }

  window.BBM_PUSH = { maybePrompt, notifyServer, enable, status, statusHTML, ensureSubscription };

  /* 이미 허용한 사람은 조용히 구독을 동기화한다 (테이블이 나중에 생긴 경우 포함) */
  if (supported && Notification.permission === "granted") {
    window.addEventListener("load", () => { ensureSubscription(); });
  }
})();
