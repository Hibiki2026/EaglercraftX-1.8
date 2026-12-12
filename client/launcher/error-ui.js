  function fail(error) {
    if (stage === "failed") return;
    setStage("failed");
    console.error("EaglercraftX startup:", error);
    if (gameScriptURL) { URL.revokeObjectURL(gameScriptURL); gameScriptURL = null; }
    var existing = document.getElementById("launch_countdown_screen");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    var panel = document.createElement("div");
    panel.id = "eaglerLaunchError";
    panel.className = "lb-app";
    panel.setAttribute("role", "alert");
    var box = document.createElement("div");
    box.className = "window";
    var brand = document.createElement("strong");
    brand.textContent = "LINK BASE GAMES";
    box.appendChild(brand);
    var title = document.createElement("h2"); title.textContent = "ゲームを起動できませんでした";
    var detail = document.createElement("p"); detail.textContent = error && error.message ? error.message : String(error);
    var help = document.createElement("p"); help.textContent = "再読み込みしても改善しない場合は、このエラー内容を管理者に伝えてください。";
    var button = document.createElement("button"); button.textContent = "再読み込み"; button.onclick = function() { location.reload(); };
    box.appendChild(title); box.appendChild(detail); box.appendChild(help); box.appendChild(button); var home = document.createElement("a");
    home.href = "/";
    home.textContent = "ホームへ";
    box.appendChild(home);
    panel.appendChild(box); document.body.appendChild(panel);
  }
