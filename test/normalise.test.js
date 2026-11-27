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
