
"use strict";
(function() {
  var stage = "waiting", gameScriptURL = null, started = false;
  var payloadPromise = null;
  window.__eaglerLaunchStage = stage;
  function setStage(value, message) {
    stage = value; window.__eaglerLaunchStage = value;
    var status = document.getElementById("gameWillLaunchIn");
    if (status && message) status.textContent = message;
  }
  // @error-ui
  // @payload
  async function launch(bootMenu) {
    if (started || stage === "failed") return;
    started = true;
    if (bootMenu) window.eaglercraftXOptsHints.showBootMenuOnLaunch = true;
    setStage("decompressing", "ゲームデータを展開中…");
    try {
      var scriptBlob = await payloadPromise;
      if (stage === "failed") return;
      setStage("loading", "ゲームを起動中…");
      gameScriptURL = URL.createObjectURL(scriptBlob);
      var script = document.createElement("script");
      script.type = "text/javascript";
      script.src = gameScriptURL;
      script.onerror = function() { fail(new Error("ゲームのJavaScriptを読み込めません。配信サーバーのContent-Security-Policy（script-src）やブラウザの設定を確認してください。")); };
      // The integrated server fetches script.src later, when a world is opened.
      // Keep the blob valid for the document lifetime (including bfcache restores).
      window.addEventListener("pagehide", function(event) {
        if (!event.persisted && gameScriptURL) {
          URL.revokeObjectURL(gameScriptURL);
          gameScriptURL = null;
        }
      });
      script.onload = function() {
        if (stage !== "failed") setStage("script-loaded");
      };
      var screen = document.getElementById("launch_countdown_screen");
      if (screen && screen.parentNode) screen.parentNode.removeChild(screen);
      document.body.style.backgroundColor = "black";
      document.head.appendChild(script);
      setTimeout(function() {
        if (stage === "loading") fail(new Error("ゲームのJavaScriptの読み込みがタイムアウトしました。"));
      }, 60000);
    } catch (error) { fail(error); }
  }
  // @countdown
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
