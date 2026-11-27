// Generates synthetic fixtures in the exact Snowflake SQL API (jsonv2) format.
// No customer data: machines M1-M4, processes "Step 1".."Step 4". Deterministic (seeded).
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'fixtures');

let seed = 42;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

const col = (name, type, scale = null) => ({ name, database: '', schema: '', table: '', byteLength: null, nullable: true, precision: null, collation: null, scale, length: null, type });
const body = (rowType, data) => ({
  resultSetMetaData: { numRows: data.length, format: 'jsonv2', partitionInfo: [{ rowCount: data.length, uncompressedSize: 1000 }], rowType },
  data, code: '090001', sqlState: '00000', statementHandle: 'demo', message: 'Statement executed successfully.'
});
const tz = (ms, code = 1440) => (ms / 1000).toFixed(0) + '.000000000 ' + code;
const s = (n) => String(n);

// chart: 14 days x 4 machines, one machine missing a couple of days
const rt = [col('DAY', 'text'), col('MACHINE_NO', 'text'), col('CHECKS', 'fixed', 0), col('NOT_OK', 'fixed', 0), col('AVG_CP', 'real')];
const chart = [];
const day0 = Date.UTC(2026, 10, 14);
for (let d = 0; d < 14; d++) {
  const day = new Date(day0 + d * 86400000).toISOString().slice(0, 10);
  for (const m of ['M1', 'M2', 'M3', 'M4']) {
    if (m === 'M3' && (d === 5 || d === 6)) continue;
    const checks = Math.round(1500 + rnd() * 900);
    const notOk = rnd() < 0.25 ? Math.round(rnd() * 12) : 0;
    chart.push([day, m, s(checks), s(notOk), null]);
  }
}
fs.writeFileSync(path.join(out, 'demo-chart.json'), JSON.stringify(body(rt, chart), null, 1));

// map: 4 machines, one ALERT
const rm = [col('MACHINE_NO', 'text'), col('LAT', 'fixed', 4), col('LNG', 'fixed', 4), col('LABEL', 'text'), col('CHECKS', 'fixed', 0), col('NOT_OK', 'fixed', 0), col('LAST_RECORD', 'timestamp_tz', 9), col('STATUS', 'text')];
const base = Date.UTC(2026, 10, 27, 8, 0, 0);
const map = [
  ['M1', '52.4081', '-1.5106', 'Line A / M1', '5783088', '0', tz(base), 'OK'],
  ['M2', '52.4095', '-1.5069', 'Line A / M2', '4120311', '0', tz(base - 4000), 'OK'],
  ['M3', '52.4062', '-1.5052', 'Line B / M3', '2890455', '17', tz(base - 61000), 'ALERT'],
  ['M4', '52.4049', '-1.5121', 'Line B / M4', '5011920', '0', tz(base - 2000), 'OK']
];
fs.writeFileSync(path.join(out, 'demo-map.json'), JSON.stringify(body(rm, map), null, 1));

// timeline: 30 tasks over 4 processes on M1, ~400s each, two with NOT_OK
const rl = [col('TASK_ID', 'text'), col('MACHINE_NO', 'text'), col('PROCESS', 'text'), col('START_TS', 'timestamp_tz', 9), col('END_TS', 'timestamp_tz', 9), col('CHECKS', 'fixed', 0), col('NOT_OK', 'fixed', 0), col('SHIFT', 'text')];
const tl = [];
let t = Date.UTC(2026, 10, 27, 6, 0, 0);
let n = 0;
while (tl.length < 30) {
  for (let p = 1; p <= 4 && tl.length < 30; p++) {
    const start = t + Math.round(rnd() * 8000), dur = 380000 + Math.round(rnd() * 40000);
    const bad = n === 6 || n === 19 ? 3 : 0;
    tl.push([`2026112706${String(Math.floor(n / 4)).padStart(2, '0')}_1/H_M1_Step ${p}`, 'M1', `Step ${p}`, tz(start, 1980), tz(start + dur, 1980), '100', s(bad), 'Day']);
    n++;
  }
  t += 1500000;
}
tl.reverse();
fs.writeFileSync(path.join(out, 'demo-timeline.json'), JSON.stringify(body(rl, tl), null, 1));
console.log('demo fixtures written:', chart.length, map.length, tl.length);
