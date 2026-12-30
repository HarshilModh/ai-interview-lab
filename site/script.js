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

  // ---- the sixty-minute strip: the timeline drives the product window ----
  var scrub = document.getElementById("scrub");
  var stage = document.getElementById("stage");
  var strip = document.getElementById("strip");
  if (scrub && stage && strip) {
    var PHASES = [0, 41, 730, 1608, 2462]; // start, first run, T5 fixed, T2 fixed, Finish
    var SCORES = ["0 / 6", "0 / 6", "1 / 6", "2 / 6", "4 / 6"];
    var ASSIST = [1100, 2462]; // 18:20 the assistant tab opens and stays until Finish
    var clock = document.getElementById("clock");
    var score = document.getElementById("st-score");
    var status = document.getElementById("st-status");
    var marks = strip.querySelectorAll(".marks li");
    var phase = -1;
    var fmt = function (t) {
      var m = Math.floor(t / 60), sec = Math.floor(t % 60);
      return (m < 10 ? "0" : "") + m + ":" + (sec < 10 ? "0" : "") + sec;
    };
    var show = function (t) {
      var p = 0;
      for (var i = 0; i < PHASES.length; i++) if (t >= PHASES[i]) p = i;
      strip.style.setProperty("--p", String(t / 3600));
      clock.textContent = fmt(t);
      scrub.setAttribute("aria-valuetext", fmt(t));
      marks.forEach(function (li) { li.classList.toggle("hit", t >= Number(li.querySelector("button").getAttribute("data-t"))); });
      // the assistant tab is active from 18:20 until Finish
      stage.toggleAttribute("data-assist", t >= ASSIST[0] && t < ASSIST[1]);
      if (p !== phase) {
        // a test run lands at each event after the start
        if (p > phase && p > 0) {
          stage.classList.remove("running");
          void stage.offsetWidth;
          stage.classList.add("running");
        }
        phase = p;
        stage.setAttribute("data-phase", String(p));
        score.textContent = SCORES[p];
        status.textContent = p === 4 ? "Sandbox removed" : "Sandbox running";
      }
    };
    // Scrolling is the clock: each step beside the window is a moment of the round.
    var pin = document.getElementById("round-pin");
    var steps = Array.prototype.slice.call(document.querySelectorAll(".round-steps li"));
    var times = steps.map(function (li) { return Number(li.getAttribute("data-t")); });
    var HOLD = 0.3; // the clock rests around each step, so its state can be read
    // the height in the viewport at which a step counts as reached
    var line = function () {
      var css = getComputedStyle(pin);
      if (css.position !== "sticky") return innerHeight / 2;
      var top = parseFloat(css.top) || 0, tall = pin.offsetHeight;
      if (innerWidth > 960) return top + tall / 2;
      return top + tall + (innerHeight - top - tall) * 0.5;
    };
    var center = function (li) { var r = li.getBoundingClientRect(); return r.top + r.height / 2; };
    var sync = function () {
      var at = line(), t = times[0];
      for (var i = 0; i < steps.length; i++) {
        var c = center(steps[i]);
        if (c > at + 1) break;
        t = times[i];
        if (i + 1 < steps.length) {
          var raw = (at - c) / (center(steps[i + 1]) - c);
          t += (times[i + 1] - times[i]) * Math.max(0, Math.min(1, (raw - HOLD) / (1 - 2 * HOLD)));
        }
      }
      t = Math.round(t);
      scrub.value = String(t);
      show(t);
      var on = 0;
      times.forEach(function (x, n) { if (t >= x) on = n; });
      steps.forEach(function (li, n) { li.classList.toggle("on", n === on); });
    };
    // the timeline and its moments scroll the page to the matching place
    var go = function (t, behavior) {
      t = Math.min(t, times[times.length - 1]);
      var i = 0;
      while (i + 2 < times.length && t >= times[i + 1]) i++;
      var f = (t - times[i]) / (times[i + 1] - times[i]);
      var raw = f <= 0 ? 0 : f >= 1 ? 1 : HOLD + f * (1 - 2 * HOLD);
      var a = center(steps[i]), b = center(steps[i + 1]);
      window.scrollTo({ top: scrollY + a + (b - a) * raw - line(), behavior: behavior });
    };
    scrub.addEventListener("input", function () { go(Number(scrub.value), "instant"); });
    // arrow keys step between the moments; a single second is too small to scroll
    scrub.addEventListener("keydown", function (e) {
      var dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      var now = Number(scrub.value);
      var next = times.filter(function (x) { return dir > 0 ? x > now : x < now; });
      if (next.length) go(dir > 0 ? next[0] : next[next.length - 1], "instant");
    });
    strip.querySelectorAll(".marks button").forEach(function (b) {
      b.addEventListener("click", function () { go(Number(b.getAttribute("data-t")), reduce ? "instant" : "smooth"); });
    });
    addEventListener("scroll", sync, { passive: true });
    addEventListener("resize", sync);
    sync();
  }

  // ---- Linear-style motion: headline words, cursor glow ----
  var h1 = document.getElementById("hero-h");
  if (h1 && !h1.classList.contains("split")) {
    var n = 0;
    var split = function (node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (c) {
        if (c.nodeType === 3) {
          var frag = document.createDocumentFragment();
          c.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
            var w = document.createElement("span");
            w.className = "w";
            w.style.setProperty("--i", String(n++));
            w.textContent = part;
            frag.appendChild(w);
          });
          node.replaceChild(frag, c);
        } else if (c.nodeType === 1) split(c);
      });
    };
    split(h1);
    h1.classList.add("split");
  }
  var fine2 = false;
  try { fine2 = matchMedia("(pointer: fine)").matches; } catch (e) {}
  if (fine2 && !reduce) {
    document.querySelectorAll(".tile, .report-card, .pipe-node, .close").forEach(function (el) {
      el.addEventListener("pointermove", function (ev) {
        var r = el.getBoundingClientRect();
        el.style.setProperty("--mx", ev.clientX - r.left + "px");
        el.style.setProperty("--my", ev.clientY - r.top + "px");
      });
    });
  }
})();

// Copy the agent setup prompt.
(function () {
  var btn = document.getElementById("agent-copy");
  var pre = document.getElementById("agent-prompt");
  if (!btn || !pre) return;
  var timer = null;
  btn.addEventListener("click", function () {
    var done = function () {
      btn.textContent = "Copied";
      clearTimeout(timer);
      timer = setTimeout(function () { btn.textContent = "Copy prompt"; }, 1600);
    };
    // Fallback: select the prompt and copy it the old way (it stays selected if that fails too).
    var fallback = function () {
      var r = document.createRange(); r.selectNodeContents(pre);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      try { if (document.execCommand("copy")) done(); } catch (e) {}
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(pre.textContent).then(done, fallback);
    } else {
      fallback();
    }
  });
})();
