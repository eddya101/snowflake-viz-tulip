const assert = require('assert');
const { normalise, parseConfig } = require('../src/core.js');
const mock = require('../fixtures/mock-snowflake.json');

const r = normalise(JSON.stringify(mock));
assert.strictEqual(r.rows.length, 4);
assert.strictEqual(r.rows[0].ID, 1);
assert.strictEqual(r.rows[0].OUTPUT, 120.5);
assert.strictEqual(r.rows[0].IS_ALERT, false);
assert.strictEqual(r.rows[1].IS_ALERT, true);
assert.strictEqual(r.rows[0].EVENT_DATE, '2023-12-09');
assert.strictEqual(r.rows[0].STARTED_AT, '2023-11-14T22:13:20.000Z');
assert.deepStrictEqual(r.rows[0].DETAILS, { line: 'A' });
assert.deepStrictEqual(r.rows[3].DETAILS, [1, 2, 3]);
assert.strictEqual(r.rows[2].OUTPUT, null);
assert.strictEqual(r.warnings.length, 0);

// array of objects
const a = normalise([{ x: 1 }, { x: 2, y: 3 }]);
assert.deepStrictEqual(a.columns.map(c => c.name), ['x', 'y']);

// multi-partition warning
const m2 = JSON.parse(JSON.stringify(mock));
m2.resultSetMetaData.partitionInfo.push({ rowCount: 1 });
assert.strictEqual(normalise(m2).warnings.length, 1);

// empty / bad
assert.deepStrictEqual(normalise('').rows, []);
assert.throws(() => normalise('not json'));
assert.throws(() => normalise({ foo: 1 }));

// config
assert.strictEqual(parseConfig('').viz, 'table');
assert.strictEqual(parseConfig('{"viz":"timeline"}').viz, 'timeline');
assert.throws(() => parseConfig('{bad'));

console.log('normalise tests passed');

// ---- helpers ----
const { helpers } = require('../src/core.js');
assert.strictEqual(helpers.formatTime('2026-11-27T07:40:00.000Z', 'YYYY-MM-DD HH:mm:ss', 'Asia/Tokyo'), '2026-11-27 16:40:00');
assert.strictEqual(helpers.formatTime('2026-11-27T16:30:00.000Z', 'MM-DD HH:mm', 'Asia/Tokyo'), '11-28 01:30');
assert.strictEqual(helpers.formatTime('2026-11-27T00:00:00.000Z', 'HH:mm', 'UTC'), '00:00');
assert.strictEqual(helpers.formatDayString('2026-11-07', 'MM-DD'), '11-07');
assert.strictEqual(helpers.numberFormatter('#,##0')(5783088), '5,783,088');
assert.strictEqual(helpers.numberFormatter('#,##0.00')(1234.5), '1,234.50');
const cf = helpers.makeColorFn({ colors: { X: '#111111' } }, { ok: 'G', ng: 'R', palette: ['p1', 'p2'] });
assert.strictEqual(cf('OK'), 'G'); assert.strictEqual(cf('ALERT'), 'R'); assert.strictEqual(cf('X'), '#111111');
assert.strictEqual(cf('a'), 'p1'); assert.strictEqual(cf('b'), 'p2'); assert.strictEqual(cf('a'), 'p1');
assert.deepStrictEqual(helpers.pickFields({ a: 1, b: 2 }, ['a']), { a: 1 });

// ---- demo fixtures normalise cleanly ----
['demo-chart', 'demo-map', 'demo-timeline'].forEach(n => {
  const r = normalise(require('../fixtures/' + n + '.json'));
  assert.ok(r.rows.length > 0 && r.warnings.length === 0, n);
});
const tl = normalise(require('../fixtures/demo-timeline.json'));
assert.strictEqual(tl.rows.filter(r => r.NOT_OK > 0).length, 2);
console.log('helper + fixture tests passed');
