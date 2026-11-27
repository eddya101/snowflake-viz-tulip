/*
 * chart renderer: grouped/stacked bars or lines using Chart.js (loaded on demand).
 *
 * Config:
 *  type: "bar" | "line"            (default bar)
 *  stacked: false
 *  mapping: { x, y, series, y2 }   y2 = optional line on a right-hand axis (summed per x)
 *  y2Label: "Not OK"
 *  format: { x: "MM-DD", y: "#,##0", y2: "#,##0" }
 *  colors: { SERIES: "#hex" }
 *  select: ["FIELD", ...]          fields sent in Item Selected
 */
(function () {
  'use strict';
  var SV = window.SnowflakeViz;
  var CHART_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';

  function render(ctx) {
    var H = ctx.helpers, cfg = ctx.config, th = ctx.theme;
    var map = cfg.mapping || {};
    if (!map.x || !map.y) throw new Error('chart needs mapping.x and mapping.y');
    var fmtY = H.numberFormatter((cfg.format || {}).y || '#,##0');
    var fmtY2 = H.numberFormatter((cfg.format || {}).y2 || (cfg.format || {}).y || '#,##0');
    var xPattern = (cfg.format || {}).x;
    var type = cfg.type === 'line' ? 'line' : 'bar';

    return H.ensureGlobal('Chart', CHART_URL, ctx.doc).then(function (Chart) {
      if (!ctx.isCurrent()) return;

      // ----- shape the data -----
      var xs = [], seriesNames = [], cell = {}, y2sum = {}, y2rows = {};
      ctx.rows.forEach(function (row) {
        var x = H.fmt(row[map.x]);
        var s = map.series ? H.fmt(row[map.series]) : '';
        if (xs.indexOf(x) < 0) xs.push(x);
        if (seriesNames.indexOf(s) < 0) seriesNames.push(s);
        cell[x + '\u0000' + s] = row;
        if (map.y2) { y2sum[x] = (y2sum[x] || 0) + (Number(row[map.y2]) || 0); if (!y2rows[x]) y2rows[x] = row; }
      });
      xs.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
      seriesNames.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });

      var colorFn = H.makeColorFn(cfg, th);
      var datasets = seriesNames.map(function (s) {
        var c = colorFn(s || map.y);
        return {
          label: s || map.y,
          data: xs.map(function (x) { var r = cell[x + '\u0000' + s]; return r && r[map.y] !== null ? Number(r[map.y]) : null; }),
          backgroundColor: c, borderColor: c, borderWidth: type === 'line' ? 2 : 0,
          borderRadius: type === 'bar' ? 3 : 0, tension: 0.25, pointRadius: type === 'line' ? 2 : 0,
          yAxisID: 'y', _series: s
        };
      });
      if (map.y2) {
        datasets.push({
          type: 'line', label: cfg.y2Label || map.y2, data: xs.map(function (x) { return y2sum[x] === undefined ? null : y2sum[x]; }),
          borderColor: th.ng, backgroundColor: th.ng, borderWidth: 2, pointRadius: 3, tension: 0.25, yAxisID: 'y2', order: -1, _y2: true
        });
      }

      // ----- DOM -----
      var wrap = ctx.doc.createElement('div');
      wrap.style.cssText = 'position:relative;width:100%;height:100%;padding:10px 12px;box-sizing:border-box';
      var canvas = ctx.doc.createElement('canvas');
      wrap.appendChild(canvas);
      ctx.body.appendChild(wrap);

      Chart.defaults.font.family = th.font;
      Chart.defaults.color = th.ink;

      var scales = {
        x: { stacked: !!cfg.stacked, grid: { display: false },
             ticks: { callback: function (v) { return xPattern ? H.formatDayString(this.getLabelForValue(v), xPattern) : this.getLabelForValue(v); } } },
        y: { stacked: !!cfg.stacked, beginAtZero: true, grid: { color: th.line },
             ticks: { callback: function (v) { return fmtY(v); } } }
      };
      if (map.y2) {
        scales.y2 = { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false },
                      ticks: { callback: function (v) { return fmtY2(v); } } };
      }

      var chart = new Chart(canvas, {
        type: type,
        data: { labels: xs, datasets: datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
          interaction: { mode: 'index', intersect: false },
          scales: scales,
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } },
            tooltip: {
              callbacks: {
                title: function (items) { var l = items[0].label; return xPattern ? H.formatDayString(l, xPattern) : l; },
                label: function (item) {
                  var f = item.dataset._y2 ? fmtY2 : fmtY;
                  return ' ' + item.dataset.label + ': ' + f(item.parsed.y);
                }
              }
            }
          },
          onClick: function (evt, elements, ch) {
            var pts = ch.getElementsAtEventForMode(evt, 'nearest', { intersect: true }, true);
            if (!pts.length) return;
            var ds = datasets[pts[0].datasetIndex], x = xs[pts[0].index];
            var row = ds._y2 ? y2rows[x] : cell[x + '\u0000' + ds._series];
            if (row) ctx.emit('Item Selected', H.pickFields(row, cfg.select));
          },
          onHover: function (evt, elements, ch) {
            var pts = ch.getElementsAtEventForMode(evt, 'nearest', { intersect: true }, true);
            evt.native.target.style.cursor = pts.length ? 'pointer' : 'default';
          }
        }
      });
      ctx.onCleanup(function () { chart.destroy(); });
    });
  }

  SV.register('chart', render);
})();
