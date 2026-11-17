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

  // ---- header state, active section, spotlight, tilt, count-up ----
  var reduce = false;
  try { reduce = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  var header = document.querySelector("header");
  function onScroll() { if (header) header.classList.toggle("scrolled", window.scrollY > 8); }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  var links = {};
  document.querySelectorAll(".nav-link").forEach(function (a) { links[a.getAttribute("href").slice(1)] = a; });
  if ("IntersectionObserver" in window) {
    var current = null;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        current = e.target.id;
        Object.keys(links).forEach(function (id) {
          if (id === current) links[id].setAttribute("aria-current", "true");
          else links[id].removeAttribute("aria-current");
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    document.querySelectorAll("main section[id]").forEach(function (sec) { io.observe(sec); });

    // Count up numbers the first time they are seen.
    var co = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        co.unobserve(e.target);
        var to = Number(e.target.getAttribute("data-count"));
        if (reduce || !to) return;
        var t0 = performance.now() + 250;
        (function tick(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / 800));
          e.target.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 4))));
          if (p < 1) requestAnimationFrame(tick);
        })(performance.now());
      });
    }, { threshold: 0.6 });
    document.querySelectorAll("[data-count]").forEach(function (el) { el.textContent = "0"; co.observe(el); });
  }

  // Pointer spotlight on cards, and a slight tilt on the hero demo (fine pointers only).
  var fine = false;
  try { fine = matchMedia("(pointer: fine)").matches; } catch (e) {}
  if (fine && !reduce) {
    document.querySelectorAll(".spot").forEach(function (el) {
      el.addEventListener("pointermove", function (ev) {
        var r = el.getBoundingClientRect();
        el.style.setProperty("--mx", ev.clientX - r.left + "px");
        el.style.setProperty("--my", ev.clientY - r.top + "px");
        if (el.classList.contains("tilt")) {
          el.style.setProperty("--ry", ((ev.clientX - r.left) / r.width - 0.5) * 4 + "deg");
          el.style.setProperty("--rx", (0.5 - (ev.clientY - r.top) / r.height) * 3 + "deg");
        }
      });
      el.addEventListener("pointerleave", function () {
        el.style.setProperty("--rx", "0deg");
        el.style.setProperty("--ry", "0deg");
      });
    });
  }
})();
