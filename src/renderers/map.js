/*
 * map renderer: circle markers on a Leaflet map (loaded on demand).
 * Circle markers need no image assets, so nothing else has to be reachable
 * except the tile server (optional; falls back to a plain background).
 *
 * Config:
 *  mapping: { lat, lng, label, color, size, popup: [fields] }
 *  colors: { VALUE: "#hex" }              categorical colours for mapping.color (OK/ALERT built in)
 *  tiles: true | false | "https://.../{z}/{x}/{y}.png"   (default OpenStreetMap)
 *  labels: true                            permanent labels next to markers
 *  timezone: "Asia/Tokyo"                  for timestamp fields in popups
 *  select: ["FIELD", ...]                  fields sent in Item Selected
 */
(function () {
  'use strict';
  var SV = window.SnowflakeViz;
  var BASE = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
  var OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

  function render(ctx) {
    var H = ctx.helpers, cfg = ctx.config, th = ctx.theme, tz = cfg.timezone || '';
    var map = cfg.mapping || {};
    if (!map.lat || !map.lng) throw new Error('map needs mapping.lat and mapping.lng');

    return Promise.all([H.loadCss(BASE + 'leaflet.css', ctx.doc), H.ensureGlobal('L', BASE + 'leaflet.js', ctx.doc)]).then(function (res) {
      if (!ctx.isCurrent()) return;
      var L = res[1];

      var pts = [];
      ctx.rows.forEach(function (row) {
        var lat = Number(row[map.lat]), lng = Number(row[map.lng]);
        if (row[map.lat] === null || row[map.lng] === null || isNaN(lat) || isNaN(lng)) return;
        pts.push({ row: row, lat: lat, lng: lng });
      });
      if (!pts.length) throw new Error('No rows with valid ' + map.lat + '/' + map.lng);

      var wrap = ctx.doc.createElement('div');
      wrap.style.cssText = 'position:relative;width:100%;height:100%';
      var div = ctx.doc.createElement('div');
      div.style.cssText = 'width:100%;height:100%;background:' + th.bg + ';font-family:' + th.font;
      wrap.appendChild(div);
      ctx.body.appendChild(wrap);

      var m = L.map(div, { zoomSnap: 0.25, attributionControl: true });
      ctx.onCleanup(function () { try { m.remove(); } catch (e) {} });

      // tiles (optional)
      var note = null;
      if (cfg.tiles !== false) {
        var loadedTiles = 0, errors = 0;
        var layer = L.tileLayer(typeof cfg.tiles === 'string' ? cfg.tiles : OSM, {
          maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
        });
        layer.on('tileload', function () { loadedTiles++; if (note) { note.remove(); note = null; } });
        layer.on('tileerror', function () {
          errors++;
          if (!loadedTiles && errors >= 3 && !note) {
            note = ctx.doc.createElement('div');
            note.style.cssText = 'position:absolute;left:8px;bottom:24px;z-index:1000;font-size:11px;color:' + th.muted + ';background:' + th.panel + ';padding:3px 6px;border-radius:4px';
            note.textContent = 'Map tiles unavailable (network). Markers still shown.';
            wrap.appendChild(note);
          }
        });
        layer.addTo(m);
      }

      // sizing
      var sizeKey = map.size, min = Infinity, max = -Infinity;
      if (sizeKey) pts.forEach(function (p) { var v = Number(p.row[sizeKey]); if (!isNaN(v)) { min = Math.min(min, v); max = Math.max(max, v); } });
      function radius(row) {
        if (!sizeKey || !isFinite(min) || max === min) return 12;
        var v = Number(row[sizeKey]); if (isNaN(v)) return 8;
        return 8 + 16 * Math.sqrt((v - min) / (max - min));
      }

      var colorFn = H.makeColorFn(cfg, th);
      var popupFields = map.popup || ctx.columns.map(function (c) { return c.name; });
      function popupHtml(row) {
        return '<div style="font-size:12px;line-height:1.5">' + (map.label ? '<b>' + H.esc(H.fmt(row[map.label])) + '</b>' : '') +
          popupFields.map(function (f) {
            var v = row[f];
            if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v)) v = H.formatTime(v, 'YYYY-MM-DD HH:mm:ss', tz);
            else if (typeof v === 'number') v = H.numberFormatter('#,##0.####')(v);
            return '<div><span style="opacity:.65">' + H.esc(f) + '</span> ' + H.esc(H.fmt(v)) + '</div>';
          }).join('') + '</div>';
      }

      var seen = {}, bounds = [];
      pts.forEach(function (p) {
        var key = map.color ? H.fmt(p.row[map.color]) : '';
        var col = map.color ? colorFn(key) : th.accent;
        seen[key] = col;
        var mk = L.circleMarker([p.lat, p.lng], {
          radius: radius(p.row), color: '#ffffff', weight: 2, fillColor: col, fillOpacity: 0.85
        }).addTo(m);
        mk.bindPopup(popupHtml(p.row));
        if (map.label && cfg.labels !== false) {
          mk.bindTooltip(H.esc(H.fmt(p.row[map.label])), { permanent: true, direction: 'right', offset: [radius(p.row) - 2, 0], opacity: 0.9 });
        }
        mk.on('click', function () { ctx.emit('Item Selected', H.pickFields(p.row, cfg.select)); });
        bounds.push([p.lat, p.lng]);
      });

      function fit() {
        if (bounds.length === 1) m.setView(bounds[0], 15);
        else m.fitBounds(bounds, { padding: [50, 50], maxZoom: 17 });
      }
      fit();

      // legend (only when colouring by a field)
      if (map.color) {
        var lg = ctx.doc.createElement('div');
        lg.style.cssText = 'position:absolute;right:10px;top:10px;z-index:1000;background:' + th.panel + ';border:1px solid ' + th.line +
          ';border-radius:6px;padding:6px 8px;font-size:12px;color:' + th.ink;
        lg.innerHTML = Object.keys(seen).map(function (k) {
          return '<div><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + seen[k] + ';margin-right:6px"></span>' + H.esc(k) + '</div>';
        }).join('');
        wrap.appendChild(lg);
      }

      var ro = null;
      if (window.ResizeObserver) {
        var first = true;
        ro = new ResizeObserver(function () { m.invalidateSize(); if (first) { first = false; fit(); } });
        ro.observe(wrap);
      }
      ctx.onCleanup(function () { if (ro) ro.disconnect(); });
    });
  }

  SV.register('map', render);
})();
