/* 배재북장 PWA — 서비스 워커 등록 + 홈 화면 추가 안내 */
(function () {
  if ("serviceWorker" in navigator) {
    // 새 서비스 워커가 활성화되면 한 번만 자동 새로고침해 최신 화면을 보여준다
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      window.location.reload();
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js")
        .then((reg) => reg.update())
        .catch(() => {});
    });
  }

  const DISMISS_KEY = "bbm_install_dismissed";
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  if (isStandalone) return;
  try { if (localStorage.getItem(DISMISS_KEY)) return; } catch (e) {}

  let deferred = null;

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch (e) {}
    const el = document.getElementById("installBanner");
    if (el) el.remove();
  }

  function showBanner(onInstall, guideText) {
    if (document.getElementById("installBanner")) return;
    const bar = document.createElement("div");
    bar.id = "installBanner";
    bar.className = "install-banner";
    bar.innerHTML =
      '<img src="/api/icon?size=192" alt="" width="40" height="40" />' +
      '<div class="install-text"><b>배재북장을 앱처럼 쓰기</b><span>' + guideText + "</span></div>" +
      (onInstall ? '<button type="button" class="install-btn" id="installBtn">추가</button>' : "") +
      '<button type="button" class="install-close" id="installClose" aria-label="닫기">×</button>';
    document.body.appendChild(bar);
    document.getElementById("installClose").addEventListener("click", dismiss);
    if (onInstall) {
      document.getElementById("installBtn").addEventListener("click", async () => {
        bar.remove();
        try {
          deferred.prompt();
          await deferred.userChoice;
        } catch (e) {}
        deferred = null;
        try { localStorage.setItem(DISMISS_KEY, "1"); } catch (e) {}
      });
    }
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    setTimeout(() => showBanner(true, "홈 화면에 추가하면 앱처럼 바로 열려요"), 2500);
  });

  window.addEventListener("appinstalled", dismiss);

  // iOS Safari는 beforeinstallprompt가 없어서 안내만 표시
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isSafari = /safari/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
  if (isIOS && isSafari) {
    setTimeout(() => showBanner(false, "공유 버튼 → “홈 화면에 추가”를 눌러주세요"), 2500);
  }
})();
