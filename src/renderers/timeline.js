/*
 * timeline renderer: horizontal bars on a time axis, one lane per group.
 * No external libraries (plain SVG). Scroll to zoom, drag to pan, double-click to reset.
 *
 * Config:
 *  mapping: { start, end, label, group, color }
 *  colorRule: { field, gt, color, else }      // optional; beats mapping.color
 *  colors: { VALUE: "#hex" }                  // optional categorical overrides for mapping.color
 *  timezone: "Asia/Tokyo"
 *  tooltip: ["FIELD", ...]                    // default: all columns
 *  select: ["FIELD", ...]                     // fields sent in Item Selected
 */
(function () {
  'use strict';
  var SV = window.SnowflakeViz;
  var NS = 'http://www.w3.org/2000/svg';

  var STEPS = [1e3, 5e3, 10e3, 30e3, 60e3, 5 * 60e3, 10 * 60e3, 15 * 60e3, 30 * 60e3, 3600e3, 2 * 3600e3,
    3 * 3600e3, 6 * 3600e3, 12 * 3600e3, 86400e3, 2 * 86400e3, 7 * 86400e3];

  function render(ctx) {
    var H = ctx.helpers, cfg = ctx.config, th = ctx.theme, tz = cfg.timezone || '';
    var map = cfg.mapping || {};
    if (!map.start) throw new Error('timeline needs mapping.start');
    var endKey = map.end, labelKey = map.label, groupKey = map.group;

    // ----- items -----
    var colorFn = H.makeColorFn(cfg, th);
    var rule = cfg.colorRule;
    function colorOf(row) {
      if (rule && rule.field) {
        return Number(row[rule.field]) > Number(rule.gt || 0) ? (rule.color || th.ng) : (rule['else'] || th.ok);
      }
      if (map.color) return colorFn(row[map.color]);
      return th.accent;
    }

    var items = [], skipped = 0;
    ctx.rows.forEach(function (row, i) {
      var s = Date.parse(row[map.start]);
      var e = endKey ? Date.parse(row[endKey]) : s;
      if (isNaN(s)) { skipped++; return; }
      if (isNaN(e) || e < s) e = s;
      var g = groupKey ? H.fmt(row[groupKey]) || '—' : '';
      items.push({ i: i, row: row, s: s, e: e, g: g, label: labelKey ? H.fmt(row[labelKey]) : '', color: colorOf(row) });
    });
    if (!items.length) throw new Error('No rows with a valid ' + map.start);

    var groups = [];
    items.forEach(function (it) { if (groups.indexOf(it.g) < 0) groups.push(it.g); });
    groups.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });

    var dMin = Math.min.apply(null, items.map(function (x) { return x.s; }));
    var dMax = Math.max.apply(null, items.map(function (x) { return x.e; }));
    if (dMax === dMin) { dMin -= 30e3; dMax += 30e3; }
    var pad = (dMax - dMin) * 0.03;
    var full = { t0: dMin - pad, t1: dMax + pad };
    var view = { t0: full.t0, t1: full.t1 };
    var selected = -1;

    // ----- DOM -----
    var wrap = ctx.doc.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;user-select:none;-webkit-user-select:none';
    var svg = ctx.doc.createElementNS(NS, 'svg');
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
    svg.style.cssText = 'display:block;touch-action:none;font-family:' + th.font;
    var tip = ctx.doc.createElement('div'); tip.className = 'svz-tip';
    var hint = ctx.doc.createElement('div');
    hint.style.cssText = 'position:absolute;right:8px;bottom:4px;font-size:11px;color:' + th.muted + ';pointer-events:none';
    hint.textContent = 'scroll to zoom · drag to pan · double-click to reset';
    wrap.appendChild(svg); wrap.appendChild(tip); wrap.appendChild(hint);
    ctx.body.appendChild(wrap);

    var GUTTER = 120, AXIS = 30, RIGHT = 12, BOTTOM = 22;
    var W = 0, Hh = 0;

    function tzOffsetMs(t) {
      var p = H.zoneParts(t, tz);
      var asUtc = Date.UTC(+p.YYYY, +p.MM - 1, +p.DD, +p.HH, +p.mm, +p.ss);
      return asUtc - Math.floor(t / 1000) * 1000;
    }

    function xOf(t) { return GUTTER + (t - view.t0) / (view.t1 - view.t0) * (W - GUTTER - RIGHT); }
    function tOf(x) { return view.t0 + (x - GUTTER) / (W - GUTTER - RIGHT) * (view.t1 - view.t0); }

    function el(name, attrs, text) {
      var n = ctx.doc.createElementNS(NS, name);
      Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (text !== undefined) n.textContent = text;
      return n;
    }

    function draw() {
      var r = wrap.getBoundingClientRect();
      W = Math.max(300, r.width); Hh = Math.max(160, r.height);
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);

      var plotW = W - GUTTER - RIGHT;
      var laneH = Math.min(70, (Hh - AXIS - BOTTOM) / groups.length);
      var barH = Math.max(10, Math.min(32, laneH * 0.58));

      var defs = el('defs');
      var clip = el('clipPath', { id: 'svzclip' });
      clip.appendChild(el('rect', { x: GUTTER, y: AXIS, width: plotW, height: laneH * groups.length }));
      defs.appendChild(clip); svg.appendChild(defs);

      // lane backgrounds + labels
      groups.forEach(function (g, gi) {
        var y = AXIS + gi * laneH;
        svg.appendChild(el('rect', { x: 0, y: y, width: W, height: laneH, fill: gi % 2 ? th.panel : th.bg, opacity: gi % 2 ? 1 : 0.55 }));
        if (g !== '') {
          var lab = el('text', { x: 10, y: y + laneH / 2 + 4, fill: th.ink, 'font-size': 13, 'font-weight': 600 }, g.length > 14 ? g.slice(0, 13) + '…' : g);
          svg.appendChild(lab);
        }
      });

      // axis ticks
      var span = view.t1 - view.t0;
      var step = STEPS[STEPS.length - 1];
      for (var k = 0; k < STEPS.length; k++) { if (span / STEPS[k] <= plotW / 95) { step = STEPS[k]; break; } }
      var off = tzOffsetMs(view.t0);
      var first = Math.ceil((view.t0 + off) / step) * step - off;
      svg.appendChild(el('line', { x1: GUTTER, y1: AXIS, x2: W - RIGHT, y2: AXIS, stroke: th.line }));
      var lastDay = '';
      for (var t = first; t <= view.t1; t += step) {
        var x = xOf(t);
        svg.appendChild(el('line', { x1: x, y1: AXIS, x2: x, y2: AXIS + laneH * groups.length, stroke: th.line, 'stroke-width': 1, opacity: 0.7 }));
        var day = H.formatTime(t, 'MM-DD', tz);
        var pat = step >= 86400e3 ? 'MM-DD' : (step < 60e3 ? 'HH:mm:ss' : 'HH:mm');
        var text = H.formatTime(t, pat, tz);
        if (step < 86400e3 && day !== lastDay) { text = day + ' ' + text; }
        lastDay = day;
        svg.appendChild(el('text', { x: x, y: AXIS - 10, fill: th.muted, 'font-size': 11, 'text-anchor': 'middle' }, text));
      }

      // bars
      var g = el('g', { 'clip-path': 'url(#svzclip)' });
      items.forEach(function (it) {
        var gi = groups.indexOf(it.g);
        var x1 = xOf(it.s), x2 = xOf(it.e);
        if (x2 < GUTTER - 4 || x1 > W) return;
        var w = Math.max(4, x2 - x1);
        var y = AXIS + gi * laneH + (laneH - barH) / 2;
        var bar = el('rect', { x: x1, y: y, width: w, height: barH, rx: 3, fill: it.color, 'data-i': it.i,
          stroke: it.i === selected ? th.ink : 'none', 'stroke-width': 2, style: 'cursor:pointer' });
        g.appendChild(bar);
        if (it.label && w > it.label.length * 7 + 10) {
          g.appendChild(el('text', { x: x1 + 6, y: y + barH / 2 + 4, fill: '#fff', 'font-size': 11, 'pointer-events': 'none' }, it.label));
        }
      });
      svg.appendChild(g);
    }

    // ----- tooltip -----
    var tipFields = cfg.tooltip || ctx.columns.map(function (c) { return c.name; });
    function tipHtml(row) {
      return tipFields.map(function (f) {
        var v = row[f];
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v)) v = H.formatTime(v, 'YYYY-MM-DD HH:mm:ss', tz);
        return '<div><span style="opacity:.7">' + H.esc(f) + '</span> ' + H.esc(H.fmt(v)) + '</div>';
      }).join('');
    }
    function itemFromEvent(e) {
      var t = e.target;
      return t && t.getAttribute && t.getAttribute('data-i') !== null ? ctx.rows[Number(t.getAttribute('data-i'))] : null;
    }
    function moveTip(e, row) {
      if (!row) { tip.style.display = 'none'; return; }
      var r = wrap.getBoundingClientRect();
      tip.innerHTML = tipHtml(row);
      tip.style.display = 'block';
      var x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
      if (x + tip.offsetWidth > r.width) x = e.clientX - r.left - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > r.height) y = e.clientY - r.top - tip.offsetHeight - 14;
      tip.style.left = Math.max(0, x) + 'px'; tip.style.top = Math.max(0, y) + 'px';
    }

    // ----- interaction -----
    var drag = null;
    function clamp() {
      var span = Math.max(1000, Math.min(view.t1 - view.t0, (full.t1 - full.t0)));
      if (view.t0 < full.t0) view.t0 = full.t0;
      if (view.t0 + span > full.t1) view.t0 = Math.max(full.t0, full.t1 - span);
      view.t1 = view.t0 + span;
    }
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = svg.getBoundingClientRect();
      var anchor = tOf(e.clientX - r.left);
      var f = e.deltaY > 0 ? 1.25 : 0.8;
      var span = (view.t1 - view.t0) * f;
      var rel = (anchor - view.t0) / (view.t1 - view.t0);
      view.t0 = anchor - rel * span; view.t1 = view.t0 + span;
      clamp(); draw();
    }, { passive: false });
    svg.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, t0: view.t0, t1: view.t1, moved: false };
      try { svg.setPointerCapture(e.pointerId); } catch (_) {}
    });
    svg.addEventListener('pointermove', function (e) {
      if (drag) {
        var dx = e.clientX - drag.x;
        if (Math.abs(dx) > 3) drag.moved = true;
        if (drag.moved) {
          var dt = -dx / (W - GUTTER - RIGHT) * (drag.t1 - drag.t0);
          view.t0 = drag.t0 + dt; view.t1 = drag.t1 + dt;
          clamp(); draw(); tip.style.display = 'none';
        }
        return;
      }
      moveTip(e, itemFromEvent(e));
    });
    svg.addEventListener('pointerup', function (e) {
      var wasClick = drag && !drag.moved;
      drag = null;
      if (wasClick) {
        var row = itemFromEvent(e);
        if (row) {
          selected = ctx.rows.indexOf(row);
          draw();
          ctx.emit('Item Selected', H.pickFields(row, cfg.select));
        }
      }
    });
    svg.addEventListener('pointerleave', function () { tip.style.display = 'none'; });
    svg.addEventListener('dblclick', function () { view = { t0: full.t0, t1: full.t1 }; draw(); });

    // ----- sizing -----
    draw();
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { draw(); }); ro.observe(wrap); }
    ctx.onCleanup(function () { if (ro) ro.disconnect(); });

    if (skipped) ctx.body.insertAdjacentHTML('afterbegin', '<div class="svz-warn" style="position:absolute;top:0;left:0;z-index:5">' + skipped + ' row(s) skipped: invalid ' + H.esc(map.start) + '</div>');
  }

  SV.register('timeline', render);
})();
