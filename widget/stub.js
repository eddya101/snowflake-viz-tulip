/*
 * Tulip custom widget stub: paste into the widget's JavaScript section.
 * Keep this tiny and stable. All real logic lives in src/core.js on GitHub.
 *
 * Props   : Data (text), Config (text)
 * Events  : Refresh (no payload), Item Selected (Text, JSON string), Error (Text), Library failed (Text)
 *
 * To release a new version: push to GitHub, then either bump VERSION to a tag
 * (e.g. 'v0.1.1') or purge jsDelivr (npm run purge) if VERSION is 'main'.
 */
var VERSION = 'main';
var BASE = (typeof window.SVIZ_BASE === 'string' && window.SVIZ_BASE) ||
  ('https://cdn.jsdelivr.net/gh/eddya101/snowflake-viz-tulip@' + VERSION);

async function loadScript(url) {
  var res = await fetch(url);                       // no custom headers (CORS)
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  var code = await res.text();
  var el = document.createElement('script');
  el.text = code;                                   // inline injection, no src
  document.body.appendChild(el);
}

(async function start() {
  var root = document.getElementById('root');
  root.textContent = 'Loading…';
  try {
    await loadScript(BASE + '/src/core.js');
    if (typeof SnowflakeViz === 'undefined') throw new Error('core.js loaded but SnowflakeViz is undefined');
    SnowflakeViz.mount(root, { getValue: getValue, setValue: setValue, fireEvent: fireEvent, base: BASE });
  } catch (e) {
    root.textContent = 'Could not load the visualization library: ' + e.message;
    try { fireEvent('Library failed', String(e.message)); } catch (_) {}
  }
})();
