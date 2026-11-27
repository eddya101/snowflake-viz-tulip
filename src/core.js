/*!
 * snowflake-viz-tulip core
 * Loaded at runtime by the Tulip widget stub (see widget/stub.js).
 * No build step: plain browser JS, also usable from Node for tests.
 *
 * Public API (window.SnowflakeViz):
 *   mount(root, api)      api = { getValue, setValue, fireEvent, base }
 *   normalise(raw)        raw Snowflake SQL API response (object or JSON text) or array of objects
 *   parseConfig(raw)      Config prop text -> config object with defaults
 *   register(name, fn)    add a renderer: fn(ctx) (may return a Promise)
 *   helpers               shared utilities for renderers
 *   VERSION
 *
 * Renderer ctx: { root, body, rows, columns, config, theme, emit, doc, helpers, onCleanup(fn) }
 * Renderers other than table/json live in src/renderers/<viz>.js and are loaded on demand from api.base.
 */
(function (global) {
  'use strict';

  var VERSION = '0.2.1';
  var REFRESH_TIMEOUT_MS = 30000;
  var DEFAULT_BASE = 'https://cdn.jsdelivr.net/gh/eddya101/snowflake-viz-tulip@main';

  // ---------- Snowflake SQL API normaliser ----------

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function castValue(v, col) {
    if (v === null || v === undefined) return null;
    var t = String(col.type || '').toLowerCase();
    switch (t) {
      case 'fixed':
        var n = Number(v);
        return isNaN(n) ? v : n;
      case 'real':
      case 'float':
        return Number(v);
      case 'boolean':
        return v === true || v === 'true' || v === '1';
      case 'date':
        return new Date(Number(v) * 86400000).toISOString().slice(0, 10);
      case 'timestamp_ntz':
      case 'timestamp_ltz':
        return new Date(Number(v) * 1000).toISOString();
      case 'timestamp_tz':
        // "<epoch seconds> <offset minutes + 1440>": the instant is the first token.
        // We return the UTC instant; display zone comes from Config.timezone.
        return new Date(Number(String(v).split(' ')[0]) * 1000).toISOString();
      case 'time':
        var s = Math.floor(Number(v));
        return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
      case 'variant':
      case 'object':
      case 'array':
        try { return JSON.parse(v); } catch (e) { return v; }
      default:
        return v;
    }
  }

  function isPlainObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  function fromObjectRows(arr, warnings) {
    var names = [], seen = {};
    arr.forEach(function (r) {
      Object.keys(r || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; names.push(k); } });
    });
    return { columns: names.map(function (n) { return { name: n, type: 'unknown' }; }), rows: arr, warnings: warnings };
  }

  /**
   * Accepts JSON text or object: Snowflake SQL API body, array of objects, or { data: [objects] }.
   * Returns { columns: [{name,type}], rows: [ {col: value} ], warnings: [] }
   */
  function normalise(raw) {
    var warnings = [];
    if (raw === null || raw === undefined || raw === '') return { columns: [], rows: [], warnings: [] };
    var obj = raw;
    if (typeof raw === 'string') {
      try { obj = JSON.parse(raw); }
      catch (e) { throw new Error('Data is not valid JSON: ' + e.message); }
    }
    if (Array.isArray(obj)) return fromObjectRows(obj, warnings);

    var meta = obj && obj.resultSetMetaData;
    if (meta && Array.isArray(meta.rowType) && Array.isArray(obj.data)) {
      var cols = meta.rowType.map(function (c) { return { name: c.name, type: c.type }; });
      if (meta.partitionInfo && meta.partitionInfo.length > 1) {
        warnings.push('Result has ' + meta.partitionInfo.length +
          ' partitions; only the first is included. Reduce rows in the Snowflake query or view.');
      }
      var rows = obj.data.map(function (arr) {
        var o = {};
        for (var i = 0; i < cols.length; i++) o[cols[i].name] = castValue(arr[i], cols[i]);
        return o;
      });
      return { columns: cols, rows: rows, warnings: warnings };
    }
    if (obj && Array.isArray(obj.data) && (obj.data.length === 0 || isPlainObject(obj.data[0]))) {
      return fromObjectRows(obj.data, warnings);
    }
    throw new Error('Unrecognised data shape. Expected a Snowflake SQL API response or an array of objects.');
  }

  // ---------- Theme & Config ----------

  var DEFAULT_THEME = {
    ink: '#14203a',
    accent: '#1b2f7a',
    ok: '#2f8a4f',
    ng: '#b8403a',
    bg: '#f3f5f8',
    panel: '#ffffff',
    line: '#d9e0ea',
    muted: '#5b6675',
    font: 'Inter, "Noto Sans JP", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    palette: ['#1b2f7a', '#2f8a4f', '#d08a1e', '#7a4fa3', '#1f8fa8', '#b8403a', '#6b7a90', '#8a9a2b']
  };

  var DEFAULT_CONFIG = {
    viz: 'table',
    title: '',
    refresh: true,
    timezone: '',   // IANA name, e.g. "Asia/Tokyo"; empty = browser local
    theme: {}
  };

  function parseConfig(raw) {
    var cfg = {};
    if (raw && typeof raw === 'object') cfg = raw;
    else if (typeof raw === 'string' && raw.trim()) {
      try { cfg = JSON.parse(raw); }
      catch (e) { throw new Error('Config is not valid JSON: ' + e.message); }
    }
    var out = {};
    Object.keys(DEFAULT_CONFIG).forEach(function (k) { out[k] = DEFAULT_CONFIG[k]; });
    Object.keys(cfg).forEach(function (k) { out[k] = cfg[k]; });
    return out;
  }

  function buildTheme(cfg) {
    var t = {};
    Object.keys(DEFAULT_THEME).forEach(function (k) { t[k] = DEFAULT_THEME[k]; });
    var over = cfg.theme || {};
    Object.keys(over).forEach(function (k) { t[k] = over[k]; });
    return t;
  }

  // ---------- Shared helpers (used by renderers) ----------

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  /** '#,##0' | '#,##0.00' | '0.0' -> formatter function */
  function numberFormatter(pattern) {
    var decimals = 0;
    var m = /\.([0#]+)/.exec(pattern || '');
    if (m) decimals = m[1].length;
    var grouping = /,/.test(pattern || '#,##0');
    var nf;
    try { nf = new Intl.NumberFormat('en-US', { useGrouping: grouping, minimumFractionDigits: decimals, maximumFractionDigits: decimals }); }
    catch (e) { nf = null; }
    return function (v) { return v === null || v === undefined || isNaN(v) ? '' : (nf ? nf.format(v) : String(v)); };
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /** Date parts of an ISO instant (or Date) in a given IANA zone. Falls back to browser local. */
  function zoneParts(d, tz) {
    var date = d instanceof Date ? d : new Date(d);
    var opts = { hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' };
    if (tz) opts.timeZone = tz;
    var parts;
    try { parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(date); }
    catch (e) { delete opts.timeZone; parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(date); }
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    return { YYYY: o.year, MM: o.month, DD: o.day, HH: o.hour === '24' ? '00' : o.hour, mm: o.minute, ss: o.second,
             MMM: MONTHS[Number(o.month) - 1] };
  }

  /** Token formatter: 'MM-DD HH:mm:ss' etc. */
  function formatTime(d, pattern, tz) {
    if (d === null || d === undefined || d === '') return '';
    var date = d instanceof Date ? d : new Date(d);
    if (isNaN(date.getTime())) return String(d);
    var p = zoneParts(date, tz);
    return String(pattern).replace(/YYYY|MMM|MM|DD|HH|mm|ss/g, function (t) { return p[t]; });
  }

  /** Format a 'YYYY-MM-DD'-style string using tokens (no timezone shifting; it is a label). */
  function formatDayString(s, pattern) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    if (!m || !pattern) return String(s);
    var p = { YYYY: m[1], MM: m[2], DD: m[3], MMM: MONTHS[Number(m[2]) - 1] };
    return String(pattern).replace(/YYYY|MMM|MM|DD/g, function (t) { return p[t]; });
  }

  var loaded = {};
  function loadText(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
      return r.text();
    });
  }
  /** Load a script once (fetch + inline, same technique as the stub). */
  function loadScript(url, doc) {
    if (loaded[url]) return loaded[url];
    loaded[url] = loadText(url).then(function (code) {
      var d = doc || document, el = d.createElement('script');
      el.text = code; d.body.appendChild(el);
    });
    loaded[url].catch(function () { delete loaded[url]; });
    return loaded[url];
  }
  function loadCss(url, doc) {
    if (loaded[url]) return loaded[url];
    loaded[url] = loadText(url).then(function (css) {
      var d = doc || document, el = d.createElement('style');
      el.textContent = css; d.head.appendChild(el);
    });
    loaded[url].catch(function () { delete loaded[url]; });
    return loaded[url];
  }
  /** Load a library only if its global is missing (e.g. Tulip's built-in Chart.js). */
  function ensureGlobal(name, url, doc) {
    if (typeof global[name] !== 'undefined') return Promise.resolve(global[name]);
    return loadScript(url, doc).then(function () {
      if (typeof global[name] === 'undefined') throw new Error('Library loaded but global "' + name + '" is missing');
      return global[name];
    });
  }

  /** Colour for a category value: explicit map > theme.ok/ng for OK/ALERT-like > palette by first-seen order. */
  function makeColorFn(cfg, theme) {
    var explicit = cfg.colors || {};
    var order = [];
    return function (key) {
      var k = String(key);
      if (explicit[k]) return explicit[k];
      var up = k.toUpperCase();
      if (up === 'OK') return theme.ok;
      if (up === 'ALERT' || up === 'NG' || up === 'NOT_OK') return theme.ng;
      var i = order.indexOf(k);
      if (i < 0) { order.push(k); i = order.length - 1; }
      return theme.palette[i % theme.palette.length];
    };
  }

  /** Pick the fields listed in config.select (or all) from a row. */
  function pickFields(row, select) {
    if (!select || !select.length) return row;
    var o = {};
    select.forEach(function (k) { o[k] = row[k]; });
    return o;
  }

  var helpers = {
    esc: esc, fmt: fmt, numberFormatter: numberFormatter, formatTime: formatTime, formatDayString: formatDayString,
    zoneParts: zoneParts, loadScript: loadScript, loadCss: loadCss, ensureGlobal: ensureGlobal,
    makeColorFn: makeColorFn, pickFields: pickFields
  };

  // ---------- Renderer registry ----------

  var renderers = {};
  function register(name, fn) { renderers[name] = fn; }

  register('table', function (ctx) {
    var cols = (ctx.config.columns && ctx.config.columns.length)
      ? ctx.config.columns.map(function (c) { return typeof c === 'string' ? { name: c } : c; })
      : ctx.columns;
    var html = '<table class="svz-table"><thead><tr>' +
      cols.map(function (c) { return '<th>' + esc(c.label || c.name) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      ctx.rows.map(function (r, i) {
        return '<tr data-i="' + i + '">' +
          cols.map(function (c) { return '<td>' + esc(fmt(r[c.name])) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
    ctx.body.innerHTML = html;
    ctx.body.querySelectorAll('tbody tr').forEach(function (tr) {
      tr.addEventListener('click', function () {
        ctx.emit('Item Selected', pickFields(ctx.rows[Number(tr.getAttribute('data-i'))], ctx.config.select));
      });
    });
  });

  register('json', function (ctx) {
    ctx.body.innerHTML = '<pre class="svz-pre">' + esc(JSON.stringify(ctx.rows, null, 2)) + '</pre>';
  });

  // ---------- Styles ----------

  var CSS = [
    '.svz{font-family:var(--svz-font);color:var(--svz-ink);background:var(--svz-bg);height:100%;display:flex;flex-direction:column;box-sizing:border-box}',
    '.svz *{box-sizing:border-box}',
    '.svz-bar{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid var(--svz-line);background:var(--svz-panel)}',
    '.svz-title{font-weight:600;font-size:15px;flex:1;color:var(--svz-ink)}',
    '.svz-btn{border:1px solid var(--svz-line);background:var(--svz-panel);color:var(--svz-ink);border-radius:6px;padding:6px 12px;font-size:13px;cursor:pointer;font-family:inherit}',
    '.svz-btn:active{background:var(--svz-bg)}',
    '.svz-btn[disabled]{opacity:.5;cursor:default}',
    '.svz-body{flex:1;min-height:0;overflow:auto;padding:0;position:relative;background:var(--svz-panel)}',
    '.svz-body.svz-pad{padding:8px 10px}',
    '.svz-msg{padding:12px 10px;font-size:13px;color:var(--svz-muted)}',
    '.svz-err{color:var(--svz-ng)}',
    '.svz-warn{color:#8a5a00;background:#fff6e0;padding:6px 10px;font-size:12px}',
    '.svz-table{border-collapse:collapse;width:100%;font-size:13px}',
    '.svz-table th{text-align:left;position:sticky;top:0;background:var(--svz-bg);padding:6px 8px;border-bottom:1px solid var(--svz-line)}',
    '.svz-table td{padding:6px 8px;border-bottom:1px solid var(--svz-bg)}',
    '.svz-table tbody tr:hover{background:var(--svz-bg);cursor:pointer}',
    '.svz-pre{margin:0;font-size:12px;padding:8px 10px}',
    '.svz-tip{position:absolute;z-index:10;pointer-events:none;background:var(--svz-ink);color:#fff;font-size:12px;line-height:1.4;padding:6px 8px;border-radius:6px;max-width:320px;box-shadow:0 2px 8px rgba(0,0,0,.25);display:none;white-space:nowrap}',
    '.svz-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--svz-line);border-top-color:var(--svz-accent);border-radius:50%;animation:svzspin .8s linear infinite;vertical-align:-2px;margin-right:6px}',
    '@keyframes svzspin{to{transform:rotate(360deg)}}'
  ].join('\n');

  function injectCss(doc) {
    if (doc.getElementById('svz-css')) return;
    var s = doc.createElement('style');
    s.id = 'svz-css';
    s.textContent = CSS;
    doc.head.appendChild(s);
  }

  function applyTheme(el, theme) {
    el.style.setProperty('--svz-font', theme.font);
    ['ink', 'accent', 'ok', 'ng', 'bg', 'panel', 'line', 'muted'].forEach(function (k) {
      el.style.setProperty('--svz-' + k, theme[k]);
    });
  }

  // ---------- Mount ----------

  function mount(root, api) {
    var doc = root.ownerDocument;
    injectCss(doc);
    var base = api.base || DEFAULT_BASE;   // old stubs do not pass base

    root.innerHTML =
      '<div class="svz">' +
        '<div class="svz-bar"><span class="svz-title"></span>' +
        '<button class="svz-btn" type="button">Refresh</button></div>' +
        '<div class="svz-warnings"></div>' +
        '<div class="svz-body"></div>' +
      '</div>';

    var shell = root.querySelector('.svz');
    var titleEl = root.querySelector('.svz-title');
    var btn = root.querySelector('.svz-btn');
    var warnEl = root.querySelector('.svz-warnings');
    var body = root.querySelector('.svz-body');

    var state = { loadError: '', data: undefined, config: undefined, refreshing: false, timer: null, token: 0, cleanups: [] };

    function emit(name, payload) {
      // Tulip event payloads are typed (we declare them as Text), so everything goes out as a string.
      if (payload !== undefined && typeof payload !== 'string') {
        payload = (payload !== null && typeof payload === 'object') ? JSON.stringify(payload) : String(payload);
      }
      try { api.fireEvent(name, payload); } catch (e) { /* never let event errors break rendering */ }
    }

    function message(text, isErr) {
      body.className = 'svz-body';
      body.innerHTML = '<div class="svz-msg' + (isErr ? ' svz-err' : '') + '">' + esc(text) + '</div>';
    }

    function runCleanups() {
      var c = state.cleanups; state.cleanups = [];
      c.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    }

    function setRefreshing(on) {
      state.refreshing = on;
      btn.disabled = on;
      btn.innerHTML = on ? '<span class="svz-spin"></span>Refreshing' : 'Refresh';
      if (state.timer) { clearTimeout(state.timer); state.timer = null; }
      if (on) {
        state.timer = setTimeout(function () {
          setRefreshing(false);
          emit('Error', 'Refresh timed out after ' + (REFRESH_TIMEOUT_MS / 1000) + 's');
          warnEl.innerHTML = '<div class="svz-warn">Refresh timed out. Showing last data.</div>';
        }, REFRESH_TIMEOUT_MS);
      }
    }

    btn.addEventListener('click', function () {
      if (state.refreshing) return;
      setRefreshing(true);
      emit('Refresh');
    });

    function fail(e, label) {
      var msg = label ? label + ': ' + e.message : e.message;
      message(msg, true);
      emit('Error', msg);
    }

    /** Resolve the renderer: built in, already registered, or fetched from src/renderers/<viz>.js */
    function getRenderer(viz) {
      if (renderers[viz]) return Promise.resolve(renderers[viz]);
      if (!/^[a-z0-9_-]+$/i.test(viz)) return Promise.resolve(null);
      var url = base + '/src/renderers/' + viz + '.js';
      return loadScript(url, doc)
        .then(function () { return renderers[viz] || null; })
        .catch(function (e) { state.loadError = url + ' (' + e.message + ')'; return null; });
    }

    function render() {
      var token = ++state.token;
      runCleanups();
      warnEl.innerHTML = '';
      var cfg;
      try { cfg = parseConfig(state.config); }
      catch (e) { fail(e); return; }

      var theme = buildTheme(cfg);
      applyTheme(shell, theme);
      titleEl.textContent = cfg.title || '';
      btn.style.display = cfg.refresh === false ? 'none' : '';

      if (state.data === undefined || state.data === null || state.data === '') {
        message('Waiting for data…');
        return;
      }

      var norm;
      try { norm = normalise(state.data); }
      catch (e) { fail(e); return; }

      if (norm.warnings.length) {
        warnEl.innerHTML = norm.warnings.map(function (w) { return '<div class="svz-warn">' + esc(w) + '</div>'; }).join('');
      }
      if (!norm.rows.length) { message('No rows returned.'); return; }

      getRenderer(cfg.viz).then(function (fn) {
        if (token !== state.token) return; // a newer render superseded this one
        if (!fn) {
          var why = state.loadError ? ' Could not load ' + state.loadError : ' Built in: table, json.';
          message('Unknown viz "' + cfg.viz + '".' + why, true);
          emit('Error', 'Unknown viz ' + cfg.viz + (state.loadError ? ' - ' + state.loadError : ''));
          return;
        }
        body.className = 'svz-body' + (cfg.viz === 'table' || cfg.viz === 'json' ? '' : '');
        body.innerHTML = '';
        var ctx = {
          root: root, body: body, rows: norm.rows, columns: norm.columns, config: cfg, theme: theme,
          emit: emit, doc: doc, helpers: helpers, base: base,
          onCleanup: function (f) { state.cleanups.push(f); },
          isCurrent: function () { return token === state.token; }
        };
        return Promise.resolve(fn(ctx)).catch(function (e) {
          if (token === state.token) fail(e, 'Renderer "' + cfg.viz + '" failed');
        });
      });
    }

    api.getValue('Data', function (v) {
      state.data = v;
      setRefreshing(false);
      render();
    });
    api.getValue('Config', function (v) {
      state.config = v;
      render();
    });

    render();
    return { render: render, state: state };
  }

  var API = {
    VERSION: VERSION,
    mount: mount,
    normalise: normalise,
    parseConfig: parseConfig,
    register: register,
    renderers: renderers,
    helpers: helpers
  };

  global.SnowflakeViz = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
