    window.addEventListener("error", function(event) {
      if (started && stage === "loading" && event.message && !document.querySelector("canvas")) fail(event.error || new Error(event.message));
    });
    window.addEventListener("unhandledrejection", function(event) {
      if (started && stage === "loading" && !document.querySelector("canvas")) fail(event.reason || new Error("不明な起動エラー"));
    });
