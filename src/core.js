/*!
 * snowflake-viz-tulip core
 * Loaded at runtime by the Tulip widget stub (see widget/stub.js).
 * No build step: plain browser JS, also usable from Node for tests.
 *
 * Public API (window.SnowflakeViz):
 *   mount(root, api)      api = { getValue, setValue, fireEvent }
 *   normalise(raw)        raw Snowflake SQL API response (object or JSON text) or array of objects
 *   parseConfig(raw)      Config prop text -> config object with defaults
 *   register(name, fn)    add a renderer: fn(ctx) where ctx = { root, rows, columns, config, emit }
 *   VERSION
 */
(function (global) {
  'use strict';

  var VERSION = '0.1.0';
  var REFRESH_TIMEOUT_MS = 30000;

  // ---------- Snowflake SQL API normaliser ----------

  function castValue(v, col) {
    if (v === null || v === undefined) return null;
    var t = String(col.type || '').toLowerCase();
    switch (t) {
      case 'fixed':
        var n = Number(v);
        return isNaN(n) ? v : n; // scale 0 -> int-like, scale > 0 -> decimal, both as Number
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
        // "<epoch seconds> <offset minutes + 1440>"; the instant is the first part
        return new Date(Number(String(v).split(' ')[0]) * 1000).toISOString();
      case 'time':
        var s = Math.floor(Number(v));
        return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
      case 'variant':
      case 'object':
      case 'array':
        try { return JSON.parse(v); } catch (e) { return v; }
      default:
        return v; // text, binary, geography (GeoJSON string by default), etc.
    }
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /**
   * Accepts: JSON text or object. Handles
   *  - Snowflake SQL API body ({ resultSetMetaData, data })
   *  - plain array of objects
   *  - { data: [ {..}, .. ] } with object rows
   * Returns { columns: [{name,type}], rows: [ {col: value} ], warnings: [] }
   */
  function normalise(raw) {
    var warnings = [];
    if (raw === null || raw === undefined || raw === '') {
      return { columns: [], rows: [], warnings: [] };
    }
    var obj = raw;
    if (typeof raw === 'string') {
      try { obj = JSON.parse(raw); }
      catch (e) { throw new Error('Data is not valid JSON: ' + e.message); }
    }

    // Plain array of objects
    if (Array.isArray(obj)) return fromObjectRows(obj, warnings);

    // Snowflake SQL API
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

    // { data: [ {..} ] }
    if (obj && Array.isArray(obj.data) && (obj.data.length === 0 || isPlainObject(obj.data[0]))) {
      return fromObjectRows(obj.data, warnings);
    }

    throw new Error('Unrecognised data shape. Expected a Snowflake SQL API response or an array of objects.');
  }

  function isPlainObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }

  function fromObjectRows(arr, warnings) {
    var names = [];
    var seen = {};
    arr.forEach(function (r) {
      Object.keys(r || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; names.push(k); } });
    });
    return {
      columns: names.map(function (n) { return { name: n, type: 'unknown' }; }),
      rows: arr,
      warnings: warnings
    };
  }

  // ---------- Config ----------

  var DEFAULT_CONFIG = {
    viz: 'table',
    title: '',
    refresh: true,         // show the refresh button
    theme: {}              // reserved: colours/fonts (phase 2)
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

  // ---------- Renderer registry ----------

  var renderers = {};
  function register(name, fn) { renderers[name] = fn; }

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

  // table (debug / baseline renderer)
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
      tr.addEventListener('click', function () { ctx.emit('Item Selected', ctx.rows[Number(tr.getAttribute('data-i'))]); });
    });
  });

  // raw JSON (debug)
  register('json', function (ctx) {
    ctx.body.innerHTML = '<pre class="svz-pre">' + esc(JSON.stringify(ctx.rows, null, 2)) + '</pre>';
  });

  // ---------- Styles ----------

  var CSS = [
    '.svz{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1c2430;height:100%;display:flex;flex-direction:column;box-sizing:border-box}',
    '.svz *{box-sizing:border-box}',
    '.svz-bar{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid #e3e8ef}',
    '.svz-title{font-weight:600;font-size:15px;flex:1}',
    '.svz-btn{border:1px solid #c5cdd9;background:#fff;border-radius:6px;padding:6px 12px;font-size:13px;cursor:pointer}',
    '.svz-btn:active{background:#eef2f7}',
    '.svz-btn[disabled]{opacity:.5;cursor:default}',
    '.svz-body{flex:1;overflow:auto;padding:8px 10px;position:relative}',
    '.svz-msg{padding:12px 10px;font-size:13px;color:#5b6675}',
    '.svz-err{color:#b3261e}',
    '.svz-warn{color:#8a5a00;background:#fff6e0;padding:6px 10px;font-size:12px}',
    '.svz-table{border-collapse:collapse;width:100%;font-size:13px}',
    '.svz-table th{text-align:left;position:sticky;top:0;background:#f4f6fa;padding:6px 8px;border-bottom:1px solid #d9e0ea}',
    '.svz-table td{padding:6px 8px;border-bottom:1px solid #eef1f6}',
    '.svz-table tbody tr:hover{background:#f7f9fc;cursor:pointer}',
    '.svz-pre{margin:0;font-size:12px}',
    '.svz-spin{display:inline-block;width:12px;height:12px;border:2px solid #c5cdd9;border-top-color:#2f6fed;border-radius:50%;animation:svzspin .8s linear infinite;vertical-align:-2px;margin-right:6px}',
    '@keyframes svzspin{to{transform:rotate(360deg)}}'
  ].join('\n');

  function injectCss(doc) {
    if (doc.getElementById('svz-css')) return;
    var s = doc.createElement('style');
    s.id = 'svz-css';
    s.textContent = CSS;
    doc.head.appendChild(s);
  }

  // ---------- Mount ----------

  function mount(root, api) {
    var doc = root.ownerDocument;
    injectCss(doc);

    root.innerHTML =
      '<div class="svz">' +
        '<div class="svz-bar"><span class="svz-title"></span>' +
        '<button class="svz-btn" type="button">Refresh</button></div>' +
        '<div class="svz-warnings"></div>' +
        '<div class="svz-body"></div>' +
      '</div>';

    var titleEl = root.querySelector('.svz-title');
    var btn = root.querySelector('.svz-btn');
    var warnEl = root.querySelector('.svz-warnings');
    var body = root.querySelector('.svz-body');

    var state = { data: undefined, config: undefined, refreshing: false, timer: null };

    function emit(name, payload) {
      // Tulip event payloads are typed (we declare them as Text), so objects go out as JSON strings.
      if (payload !== undefined && typeof payload !== 'string') {
        payload = (payload !== null && typeof payload === 'object') ? JSON.stringify(payload) : String(payload);
      }
      try { api.fireEvent(name, payload); } catch (e) { /* never let event errors break rendering */ }
    }

    function message(text, isErr) {
      body.innerHTML = '<div class="svz-msg' + (isErr ? ' svz-err' : '') + '">' + esc(text) + '</div>';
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

    function render() {
      warnEl.innerHTML = '';
      var cfg;
      try { cfg = parseConfig(state.config); }
      catch (e) { message(e.message, true); emit('Error', e.message); return; }

      titleEl.textContent = cfg.title || '';
      btn.style.display = cfg.refresh === false ? 'none' : '';

      if (state.data === undefined || state.data === null || state.data === '') {
        message('Waiting for data…');
        return;
      }

      var norm;
      try { norm = normalise(state.data); }
      catch (e) { message(e.message, true); emit('Error', e.message); return; }

      if (norm.warnings.length) {
        warnEl.innerHTML = norm.warnings.map(function (w) { return '<div class="svz-warn">' + esc(w) + '</div>'; }).join('');
      }
      if (!norm.rows.length) { message('No rows returned.'); return; }

      var fn = renderers[cfg.viz];
      if (!fn) { message('Unknown viz "' + cfg.viz + '". Available: ' + Object.keys(renderers).join(', '), true); return; }

      body.innerHTML = '';
      try {
        fn({ root: root, body: body, rows: norm.rows, columns: norm.columns, config: cfg, emit: emit, doc: doc });
      } catch (e) {
        message('Renderer "' + cfg.viz + '" failed: ' + e.message, true);
        emit('Error', e.message);
      }
    }

    // Prop wiring. getValue(name, cb) fires on every change (and may be undefined at load).
    api.getValue('Data', function (v) {
      state.data = v;
      setRefreshing(false); // any new Data completes a refresh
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
    renderers: renderers
  };

  global.SnowflakeViz = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
