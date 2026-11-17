// Theme toggle and copy button for the landing page.
(function () {
  var root = document.documentElement;
  var KEY = "rehearse.theme";

  function applyLabel() {
    var dark = root.dataset.theme === "dark";
    var btn = document.getElementById("theme-toggle");
    if (!btn) return;
    var label = dark ? "Switch to light theme" : "Switch to dark theme";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.querySelector(".icon-sun").style.display = dark ? "" : "none";
    btn.querySelector(".icon-moon").style.display = dark ? "none" : "";
  }

  var toggle = document.getElementById("theme-toggle");
  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem(KEY, next); } catch (e) {}
      applyLabel();
    });
  }
  applyLabel();

  // Follow the system until a theme has been chosen.
  function stored() { try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; } catch (e) { return null; } }
  function followSystem() {
    if (stored()) return;
    try { root.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; applyLabel(); } catch (e) {}
  }
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", followSystem); } catch (e) {}
  window.addEventListener("focus", followSystem);

  var copy = document.getElementById("copy-btn");
  var input = document.getElementById("install-cmd");
  var timer = null;
  if (copy && input) {
    copy.addEventListener("click", function () {
      var done = function () {
        copy.textContent = "Copied";
        clearTimeout(timer);
        timer = setTimeout(function () { copy.textContent = "Copy"; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(input.value).then(done, function () { input.select(); done(); });
      } else {
        input.select();
        try { document.execCommand("copy"); } catch (e) {}
        done();
      }
    });
  }
})();
