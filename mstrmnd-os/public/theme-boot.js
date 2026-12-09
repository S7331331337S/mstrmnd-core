(function () {
  try {
    var t = localStorage.getItem("mstrmnd:theme") || "dark";
    if (t === "system") {
      t = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    document.documentElement.dataset.theme = t;
  } catch (e) {
    document.documentElement.dataset.theme = "dark";
  }
})();
