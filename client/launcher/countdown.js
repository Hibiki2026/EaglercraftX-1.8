  function init() {
    var number = document.getElementById("launchCountdownNumber");
    var progress = document.getElementById("launchCountdownProgress");
    var end = Date.now() + 5000;
    var interval;
    function begin(bootMenu) { clearInterval(interval); launch(bootMenu); }
    document.getElementById("skipCountdown").addEventListener("click", function() { begin(false); });
    document.getElementById("bootMenu").addEventListener("click", function() { begin(true); });
    window.addEventListener("error", function(event) {
      if (started && stage === "loading" && event.message && !document.querySelector("canvas")) fail(event.error || new Error(event.message));
    });
    window.addEventListener("unhandledrejection", function(event) {
      if (started && stage === "loading" && !document.querySelector("canvas")) fail(event.reason || new Error("不明な起動エラー"));
    });
    // Yield to the browser before decoding the large offline payload.
    payloadPromise = new Promise(function(resolve, reject) {
      setTimeout(function() { prepare().then(resolve, reject); }, 0);
    });
    payloadPromise.catch(function(error) { clearInterval(interval); fail(error); });
    interval = setInterval(function() {
      var remaining = Math.max(0, end - Date.now());
      if (number) number.textContent = String(Math.ceil(remaining / 1000));
      if (progress) progress.style.width = String(100 - remaining / 50) + "%";
      if (!remaining) begin(false);
    }, 50);
  }
