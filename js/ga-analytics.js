/**
 * YUWURI — Google Analytics 4 dashboard (server-side, GA4 Data API).
 * Data diambil dari API route /api/analytics (BetaAnalyticsDataClient
 * di server dengan service account). Tidak ada OAuth di browser.
 *
 * Data yang diambil:
 *  - ringkasan 7/28/90 hari (users, new users, sessions, views, durasi, engagement)
 *  - grafik pengguna harian + perbandingan periode sebelumnya
 *  - halaman teratas, sumber traffic, perangkat, pengguna aktif saat ini
 * Kalau endpoint tidak tersedia (mis. dibuka via static server tanpa
 * Vercel), dashboard menampilkan data contoh (mode demo).
 */
(function () {
  "use strict";

  var LS_RANGE = "yuwuri_ga_range";
  var API_URL = "/api/analytics";

  var state = {
    root: null,
    range: 28,
    loading: false,
    data: null
  };

  /* ------------------------------------------------------------------ utils */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function num(value) {
    var n = Number(value);
    if (!isFinite(n)) return "0";
    return new Intl.NumberFormat("id-ID").format(Math.round(n));
  }

  function pct(value) {
    var n = Number(value);
    if (!isFinite(n)) return "—";
    return (n * 100).toFixed(1).replace(".", ",") + "%";
  }

  function duration(seconds) {
    var s = Math.round(Number(seconds) || 0);
    var m = Math.floor(s / 60);
    var rest = s % 60;
    return m + "m " + String(rest).padStart(2, "0") + "s";
  }

  function dateKey(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function status(text, kind) {
    var el = $("[data-ga-status]");
    if (!el) return;
    el.innerHTML = text;
    el.className = "yw-ga-bar" + (kind === "error" ? " yw-notice--error" : "");
  }

  function sumRows(rows) {
    var out = { users: 0, newUsers: 0, sessions: 0, views: 0, avgDuration: 0, engagement: 0 };
    rows.forEach(function (r) {
      out.users += r.users;
      out.newUsers += r.newUsers;
      out.sessions += r.sessions;
      out.views += r.views;
      out.avgDuration += r.avgDuration;
      out.engagement += r.engagement;
    });
    if (rows.length) {
      out.avgDuration = out.avgDuration / rows.length;
      out.engagement = out.engagement / rows.length;
    }
    return out;
  }

  /* ------------------------------------------------------------------ fetch */

  function fetchAnalytics() {
    return fetch(API_URL + "?days=" + encodeURIComponent(state.range), {
      headers: { Accept: "application/json" }
    }).then(function (res) {
      return res.text().then(function (text) {
        var json = {};
        try {
          json = text ? JSON.parse(text) : {};
        } catch (e) {}
        if (!res.ok) {
          var msg = json.error || "";
          if (!msg) {
            msg =
              "HTTP " + res.status +
              " — endpoint /api/analytics tidak tersedia. Buka dashboard lewat Vercel / `vercel dev`, bukan static server langsung.";
          }
          throw new Error(msg);
        }
        return json;
      });
    });
  }

  /* ------------------------------------------------------------- demo data */

  function demoData(days) {
    var rows = [];
    var today = new Date();
    var seed = 7;
    function rnd() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    }
    for (var i = days - 1; i >= 0; i--) {
      var d = new Date(today);
      d.setDate(d.getDate() - i);
      var dow = d.getDay();
      var weekend = dow === 0 || dow === 6 ? 1.28 : 1;
      var trend = 1 + (days - i) / (days * 2.4);
      var users = Math.round((150 + rnd() * 90) * weekend * trend);
      rows.push({
        date: dateKey(d),
        users: users,
        newUsers: Math.round(users * (0.42 + rnd() * 0.16)),
        sessions: Math.round(users * (1.24 + rnd() * 0.28)),
        views: Math.round(users * (2.6 + rnd() * 1.1)),
        avgDuration: 78 + rnd() * 46,
        engagement: 0.46 + rnd() * 0.16
      });
    }
    var current = sumRows(rows);
    var previous = {
      users: Math.round(current.users * 0.86),
      newUsers: Math.round(current.newUsers * 0.83),
      sessions: Math.round(current.sessions * 0.88),
      views: Math.round(current.views * 0.85),
      avgDuration: current.avgDuration * 0.94,
      engagement: current.engagement * 0.97
    };
    return {
      demo: true,
      rows: rows,
      current: current,
      previous: previous,
      pages: [
        { label: "/index.html", views: 1842, users: 690 },
        { label: "/catalog.html", views: 1263, users: 498 },
        { label: "/product-detail.html", views: 884, users: 372 },
        { label: "/about.html", views: 402, users: 208 },
        { label: "/contact.html", views: 268, users: 141 },
        { label: "/cart.html", views: 197, users: 96 }
      ],
      sources: [
        { label: "Organic Search", value: 1420 },
        { label: "Direct", value: 860 },
        { label: "Social", value: 512 },
        { label: "Referral", value: 208 },
        { label: "Email", value: 74 }
      ],
      devices: [
        { label: "mobile", value: 2110 },
        { label: "desktop", value: 1180 },
        { label: "tablet", value: 96 }
      ],
      realtime: 7
    };
  }

  /* --------------------------------------------------------------- render */

  function delta(current, previous, invert) {
    if (previous == null || !isFinite(previous) || previous === 0) return "";
    var diff = ((current - previous) / previous) * 100;
    if (!isFinite(diff)) return "";
    var up = diff >= 0;
    var good = invert ? !up : up;
    return (
      '<span class="' +
      (good ? "yw-kpi__hint--up" : "yw-kpi__hint--down") +
      '">' +
      (up ? "▲" : "▼") +
      " " +
      Math.abs(diff).toFixed(1).replace(".", ",") +
      "% vs periode lalu</span>"
    );
  }

  function renderKpis(data) {
    var c = data.current;
    var p = data.previous;
    var map = {
      activeUsers: { value: num(c.users), hint: delta(c.users, p && p.users) },
      newUsers: { value: num(c.newUsers), hint: delta(c.newUsers, p && p.newUsers) },
      sessions: { value: num(c.sessions), hint: delta(c.sessions, p && p.sessions) },
      screenPageViews: { value: num(c.views), hint: delta(c.views, p && p.views) },
      averageSessionDuration: { value: duration(c.avgDuration), hint: delta(c.avgDuration, p && p.avgDuration) },
      engagementRate: { value: pct(c.engagement), hint: delta(c.engagement, p && p.engagement) }
    };
    Object.keys(map).forEach(function (key) {
      var el = $('[data-ga-kpi="' + key + '"]');
      if (!el) return;
      el.textContent = map[key].value;
      var hint = $('[data-ga-kpi-hint="' + key + '"]');
      if (hint) hint.innerHTML = map[key].hint || "&nbsp;";
    });
    var rt = $("[data-ga-realtime]");
    if (rt) rt.textContent = num(data.realtime);
  }

  function renderChart(data) {
    var svg = $("[data-ga-chart]");
    if (!svg) return;
    var rows = data.rows;
    if (!rows.length) {
      svg.innerHTML = "";
      return;
    }
    var W = 640;
    var H = 220;
    var padL = 34;
    var padR = 8;
    var padT = 12;
    var padB = 24;
    var max = Math.max.apply(
      null,
      rows.map(function (r) {
        return r.users;
      })
    );
    max = Math.max(max, 10) * 1.12;
    var innerW = W - padL - padR;
    var innerH = H - padT - padB;
    var step = rows.length > 1 ? innerW / (rows.length - 1) : innerW;

    function x(i) {
      return padL + i * step;
    }
    function y(v) {
      return padT + innerH - (v / max) * innerH;
    }

    var line = rows
      .map(function (r, i) {
        return (i === 0 ? "M" : "L") + x(i).toFixed(1) + " " + y(r.users).toFixed(1);
      })
      .join(" ");

    var area = line + " L" + x(rows.length - 1).toFixed(1) + " " + (padT + innerH) + " L" + padL + " " + (padT + innerH) + " Z";

    var grid = "";
    for (var g = 0; g <= 4; g++) {
      var gy = padT + (innerH / 4) * g;
      var val = Math.round(max - (max / 4) * g);
      grid +=
        '<line class="yw-chart__grid" x1="' +
        padL +
        '" y1="' +
        gy.toFixed(1) +
        '" x2="' +
        (W - padR) +
        '" y2="' +
        gy.toFixed(1) +
        '"/>' +
        '<text class="yw-chart__label" x="' +
        (padL - 6) +
        '" y="' +
        (gy + 3).toFixed(1) +
        '" text-anchor="end">' +
        num(val) +
        "</text>";
    }

    var labels = "";
    var every = Math.max(1, Math.ceil(rows.length / 6));
    rows.forEach(function (r, i) {
      if (i % every !== 0 && i !== rows.length - 1) return;
      var parts = r.date.split("-");
      labels +=
        '<text class="yw-chart__label" x="' +
        x(i).toFixed(1) +
        '" y="' +
        (H - 6) +
        '" text-anchor="middle">' +
        parts[2] +
        "/" +
        parts[1] +
        "</text>";
    });

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML =
      '<defs><linearGradient id="ywChartFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#000000" stop-opacity="0.14"/>' +
      '<stop offset="100%" stop-color="#000000" stop-opacity="0"/>' +
      "</linearGradient></defs>" +
      grid +
      '<path class="yw-chart__area" d="' + area + '"/>' +
      '<path class="yw-chart__line" d="' + line + '"/>' +
      labels;
  }

  function renderPages(data) {
    var body = $("[data-ga-pages]");
    if (!body) return;
    if (!data.pages.length) {
      body.innerHTML = '<tr><td colspan="3" class="yw-tiny">Belum ada data halaman.</td></tr>';
      return;
    }
    var max = data.pages[0].views || 1;
    body.innerHTML = data.pages
      .map(function (p) {
        return (
          "<tr><td>" +
          esc(p.label) +
          '<div class="yw-bar"><span style="width:' +
          Math.max(3, Math.round((p.views / max) * 100)) +
          '%"></span></div></td><td class="yw-muted">' +
          num(p.users) +
          "</td><td>" +
          num(p.views) +
          "</td></tr>"
        );
      })
      .join("");
  }

  function renderList(sel, items, suffix) {
    var el = $(sel);
    if (!el) return;
    if (!items.length) {
      el.innerHTML = '<p class="yw-tiny">Belum ada data.</p>';
      return;
    }
    var total = items.reduce(function (s, i) {
      return s + i.value;
    }, 0) || 1;
    el.innerHTML = items
      .map(function (item) {
        return (
          '<div class="yw-source-row"><div style="flex:1">' +
          '<div style="display:flex;justify-content:space-between;gap:1rem"><span>' +
          esc(item.label) +
          "</span><span>" +
          num(item.value) +
          (suffix || "") +
          "</span></div>" +
          '<div class="yw-bar"><span style="width:' +
          Math.max(2, Math.round((item.value / total) * 100)) +
          '%"></span></div></div></div>'
        );
      })
      .join("");
  }

  function render(data) {
    state.data = data;
    renderKpis(data);
    renderChart(data);
    renderPages(data);
    renderList("[data-ga-sources]", data.sources, "");
    renderList("[data-ga-devices]", data.devices, "");
    var tag = $("[data-ga-mode]");
    if (tag) {
      tag.textContent = data.demo ? "Data contoh (demo)" : "Data live GA4";
      tag.className = "yw-badge " + (data.demo ? "yw-badge--off" : "yw-badge--ok");
    }
    var propEl = $("[data-ga-property-id]");
    if (propEl && data.propertyId) propEl.textContent = data.propertyId;
  }

  function setLoading(on) {
    state.loading = on;
    $$("[data-ga-refresh], [data-ga-range]").forEach(function (el) {
      el.disabled = on;
    });
    var btn = $("[data-ga-refresh]");
    if (btn) btn.textContent = on ? "Memuat…" : "Muat ulang";
  }

  /* ------------------------------------------------------------------ load */

  function load() {
    if (!state.root || state.loading) return;
    setLoading(true);
    status('<span class="yw-ga-bar__status"><span class="yw-dot"></span>Mengambil data dari GA4 via server (/api/analytics)…</span>');

    fetchAnalytics()
      .then(function (data) {
        render(data);
        status(
          '<span class="yw-ga-bar__status"><span class="yw-dot yw-dot--live"></span>Terhubung ke properti ' +
            esc(data.propertyId || "") +
            " · " +
            state.range +
            " hari terakhir</span>"
        );
      })
      .catch(function (err) {
        status('<span class="yw-ga-bar__status"><span class="yw-dot"></span>GA4: ' + esc(err.message || err) + "</span>", "error");
        if (!state.data) render(demoData(state.range));
      })
      .then(function () {
        setLoading(false);
      });
  }

  /* ------------------------------------------------------------------ init */

  function init() {
    var root = $("[data-ga-dashboard]");
    if (!root) return;
    state.root = root;

    try {
      localStorage.removeItem("yuwuri_ga_token");
      var savedRange = Number(localStorage.getItem(LS_RANGE));
      if (savedRange === 7 || savedRange === 28 || savedRange === 90) state.range = savedRange;
    } catch (e) {}

    var connectBtn = $("[data-ga-connect]", root);
    if (connectBtn) connectBtn.remove();

    var legacyProp = $("[data-ga-property]", root);
    if (legacyProp) legacyProp.readOnly = true;

    $$("[data-ga-range]", root).forEach(function (btn) {
      var value = Number(btn.getAttribute("data-ga-range"));
      btn.classList.toggle("is-active", value === state.range);
      btn.addEventListener("click", function () {
        state.range = value;
        $$("[data-ga-range]", root).forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        try {
          localStorage.setItem(LS_RANGE, String(value));
        } catch (e) {}
        load();
      });
    });

    var refreshBtn = $("[data-ga-refresh]", root);
    if (refreshBtn) refreshBtn.addEventListener("click", load);

    load();
  }

  window.YuwuriAnalytics = {
    init: init,
    refresh: load,
    demo: function () {
      render(demoData(state.range));
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
