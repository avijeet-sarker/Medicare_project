// Apply only a display preference before the first paint. No account data is stored.
try {
  if (localStorage.getItem("medicare-theme") === "dark")
    document.documentElement.dataset.theme = "dark";
} catch {}
