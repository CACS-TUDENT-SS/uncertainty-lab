import assert from 'node:assert/strict';
import {
  parseDataTable,
  computeAnalysis,
  formatPair,
  formatSig,
  splitPastedRows,
  parseGridTable,
} from '../js/uncertainty.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
}

test('parses tab-separated table with header and four columns', () => {
  const parsed = parseDataTable(
    'Current, I / A\tVoltage, V / V\t±I / A\t±V / V\n0.1\t0.5\t0.01\t0.02\n0.2\t1.0\t0.01\t0.02\n0.3\t1.5\t0.01\t0.02'
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mapping, 'xyxy');
  assert.equal(parsed.points.length, 3);
  assert.equal(parsed.headers[0], 'Current, I / A');
  assert.equal(parsed.points[0].ux, 0.01);
  assert.equal(parsed.points[0].uy, 0.02);
});

test('auto-detects three-column table as x, y, y-error', () => {
  const parsed = parseDataTable('x,y,uy\n1,2,0.1\n2,4,0.1\n3,6,0.1');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mapping, 'xyy');
  assert.equal(parsed.points[1].uy, 0.1);
  assert.equal(parsed.points[1].ux, 0);
});

test('parses headerless whitespace and comma tables', () => {
  const spaced = parseDataTable('1 2.5\n2 4.5\n3 6.5');
  assert.equal(spaced.ok, true);
  assert.equal(spaced.points[2].y, 6.5);
  const commas = parseDataTable('1, 2.5, 0.2\n2, 4.5, 0.2\n3, 6.5, 0.2');
  assert.equal(commas.ok, true);
  assert.equal(commas.mapping, 'xyy');
  assert.equal(commas.points[0].uy, 0.2);
});

test('parses error-only override layout', () => {
  const parsed = parseDataTable('x,y,ux\n1,2,0.1\n2,4,0.1\n3,6,0.1', 'xxy');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.mapping, 'xxy');
  assert.equal(parsed.points[0].ux, 0.1);
  assert.equal(parsed.points[0].uy, 0);
});

test('rejects bad tables with clear messages', () => {
  assert.equal(parseDataTable('').ok, false);
  assert.equal(parseDataTable('x,y\n1,2').ok, false);
  assert.match(parseDataTable('x,y,±y\n0.1,0.5 ± 0.02\n0.2,1.0 ± 0.02').error, /remove the ± sign/i);
  assert.match(parseDataTable('x,y\n1,2\n2,oops').error, /not a number/i);
  assert.match(parseDataTable('x,y,uy\n1,2,-0.1\n2,3,0.1').error, /cannot be negative/i);
  assert.match(parseDataTable('x,y,uy\n1,2\n2,3,0.1').error, /expected 3/i);
  assert.match(parseDataTable('1,2\n2,3\n3,4', 'xyxy').error, /needs 4 columns/i);
  assert.throws(() => computeAnalysis(parseDataTable('x,y\n1,2\n1,3', 'xy').points), /all the same/);
});

test('ordinary least squares regression is correct', () => {
  const parsed = parseDataTable('x,y\n1,3\n2,5\n3,7\n4,9');
  const a = computeAnalysis(parsed.points);
  close(a.slope, 2);
  close(a.intercept, 1);
  close(a.rSquared, 1);
  close(a.meanX, 2.5);
  close(a.meanY, 6);
  assert.equal(a.method, 'leastSquaresSE');
  assert.equal(a.uSlope, 0);
});

test('min/max slopes use inverse corners of endpoint error bars', () => {
  const parsed = parseDataTable('x,y,ux,uy\n0,0,0.1,0.2\n1,1,0.1,0.2\n2,2.2,0.1,0.2\n3,2.8,0.1,0.2');
  const a = computeAnalysis(parsed.points);
  const first = { x: 0, y: 0 };
  const last = { x: 3, y: 2.8 };
  const expectedMax = (last.y + 0.2 - (first.y - 0.2)) / (last.x - 0.1 - (first.x + 0.1));
  const expectedMin = (last.y - 0.2 - (first.y + 0.2)) / (last.x + 0.1 - (first.x - 0.1));
  close(a.maxSlope, expectedMax, 1e-12);
  close(a.minSlope, expectedMin, 1e-12);
  close(a.uSlope, (expectedMax - expectedMin) / 2, 1e-12);
  const cSteep = first.y - 0.2 - expectedMax * (first.x + 0.1);
  const cShallow = first.y + 0.2 - expectedMin * (first.x - 0.1);
  close(a.uIntercept, Math.abs(cSteep - cShallow) / 2, 1e-12);
  close(a.steepIntercept, cSteep, 1e-12);
  close(a.shallowIntercept, cShallow, 1e-12);
  assert.equal(a.method, 'minmax');
  assert.ok(a.maxSlope > a.slope && a.slope > a.minSlope);
});

test('y-error-only table matches classic endpoint formula', () => {
  const parsed = parseDataTable('x,y,uy\n1,2,0.2\n2,4,0.2\n3,6.4,0.2');
  const a = computeAnalysis(parsed.points);
  close(a.maxSlope, (6.4 + 0.2 - (2 - 0.2)) / (3 - 1), 1e-12);
  close(a.minSlope, (6.4 - 0.2 - (2 + 0.2)) / (3 - 1), 1e-12);
  close(a.uSlope, (a.maxSlope - a.minSlope) / 2, 1e-12);
  assert.ok(Number.isFinite(a.seSlope));
});

test('falls back to least-squares standard error without errors', () => {
  const parsed = parseDataTable('x,y\n1,1\n2,2.1\n3,2.9\n4,4.2');
  const a = computeAnalysis(parsed.points);
  assert.equal(a.method, 'leastSquaresSE');
  assert.ok(a.uSlope > 0);
  close(a.maxSlope, a.slope + a.uSlope, 1e-12);
  close(a.minSlope, a.slope - a.uSlope, 1e-12);
  close(a.steepIntercept, a.meanY - a.maxSlope * a.meanX, 1e-12);
});

test('falls back when endpoint x error bars overlap', () => {
  const parsed = parseDataTable('x,y,ux,uy\n1,2,0.8,0.1\n2,3.9,0.1,0.1\n2.5,5.1,0.8,0.1', 'xyxy');
  const a = computeAnalysis(parsed.points);
  assert.equal(a.method, 'leastSquaresSE');
});

test('throws when x values are all equal', () => {
  assert.throws(() => computeAnalysis([{ x: 1, y: 2 }, { x: 1, y: 3 }, { x: 1, y: 4 }]), /all the same/);
});

test('sorted points keep the regression order-independent', () => {
  const a = computeAnalysis([
    { x: 3, y: 6, ux: 0.1, uy: 0.2 },
    { x: 1, y: 2, ux: 0.1, uy: 0.2 },
    { x: 2, y: 4, ux: 0.1, uy: 0.2 },
  ]);
  assert.deepEqual(a.points.map((point) => point.x), [1, 2, 3]);
  close(a.slope, 2);
});

test('formats value and uncertainty to matching decimal places', () => {
  assert.deepEqual(formatPair(4.9512, 0.063), { value: '4.95', unc: '0.06' });
  assert.deepEqual(formatPair(0.027, 0.019), { value: '0.03', unc: '0.02' });
  assert.deepEqual(formatPair(12.34, 0.099), { value: '12.3', unc: '0.1' });
  assert.deepEqual(formatPair(4.9512, 0.0099), { value: '4.95', unc: '0.01' });
  assert.deepEqual(formatPair(4.9512, 0.0019), { value: '4.951', unc: '0.002' });
  assert.deepEqual(formatPair(0.00001, 0.0002), { value: '0.0000', unc: '0.0002' });
  assert.deepEqual(formatPair(-0.00001, 0.0002), { value: '0.0000', unc: '0.0002' });
});

test('formats significant figures cleanly', () => {
  assert.equal(formatSig(4.95123, 4), '4.951');
  assert.equal(formatSig(0.0012345, 3), '0.00123');
  assert.equal(formatSig(123456789, 3), '1.23e8');
  assert.equal(formatPair(123456789, 1000000).unc, '1000000');
  assert.ok(formatPair(1.23e16, 1e15).value.includes('×10¹⁵'));
});

test('splits pasted sheet blocks and skips a header row', () => {
  const pasted = splitPastedRows('Current / A\tVoltage / V\t±V / V\n0.1\t0.51\t0.03\n0.2\t1.00\t0.03');
  assert.equal(pasted.ok, true);
  assert.equal(pasted.columnCount, 3);
  assert.deepEqual(pasted.headers, ['Current / A', 'Voltage / V', '±V / V']);
  assert.deepEqual(pasted.rows, [['0.1', '0.51', '0.03'], ['0.2', '1.00', '0.03']]);
});

test('splits comma and space pastes and pads a short trailing error cell', () => {
  const commas = splitPastedRows('x, y, ±y, ±x\n1, 2, 0.1\n2, 4, 0.1, 0.01');
  assert.equal(commas.ok, true);
  assert.equal(commas.columnCount, 4);
  assert.deepEqual(commas.rows[0], ['1', '2', '0.1', '']);
  assert.deepEqual(commas.rows[1], ['2', '4', '0.1', '0.01']);
  const spaces = splitPastedRows('1 2.5\n2 4.5\n3 6.5');
  assert.equal(spaces.ok, true);
  assert.equal(spaces.columnCount, 2);
  assert.equal(spaces.rows[2][1], '6.5');
});

test('rejects unusable pasted blocks', () => {
  assert.match(splitPastedRows('').error, /empty/i);
  assert.match(splitPastedRows('1,2,3,4,5\n6,7,8,9,10').error, /2 to 4 columns/i);
  assert.match(splitPastedRows('1\n2\n3').error, /2 to 4 columns/i);
  assert.match(splitPastedRows('x,y,±y\n1,2 ± 0.1\n2,4 ± 0.1').error, /remove the ± sign/i);
});

test('validates the editable grid and reports bad cells by position', () => {
  const rows = [
    ['1', '2', '0.1'],
    ['', '', ''],
    ['2', 'oops', '0.1'],
    ['3', '6.2', '-0.1'],
  ];
  const result = parseGridTable(rows, 'xyy');
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 2);
  assert.deepEqual(result.errors[0], { row: 2, col: 1, message: 'Row 3: “oops” is not a number.' });
  assert.deepEqual(result.errors[1], { row: 3, col: 2, message: 'Row 4: an uncertainty cannot be negative.' });
});

test('accepts complete grid rows, ignores blank rows, and treats blank errors as zero', () => {
  const rows = [
    ['1', '2', ''],
    ['', '', ''],
    ['2', '4.1', '0.2'],
    ['3', '5.9', '0.2'],
  ];
  const result = parseGridTable(rows, 'xyy');
  assert.equal(result.ok, true);
  assert.equal(result.points.length, 3);
  assert.equal(result.points[0].uy, 0);
  assert.equal(result.points[2].uy, 0.2);
  assert.equal(result.hasYError, true);
  assert.equal(result.hasXError, false);
  const analysis = computeAnalysis(result.points);
  assert.equal(analysis.method, 'minmax');
});

test('reports incomplete grid tables separately from errors', () => {
  const empty = parseGridTable([['', ''], ['', '']], 'xy');
  assert.equal(empty.ok, false);
  assert.equal(empty.notEnough, true);
  assert.equal(empty.errors.length, 0);
  const partial = parseGridTable([['1', '2'], ['', ''], ['', '']], 'xy');
  assert.equal(partial.ok, false);
  assert.equal(partial.notEnough, true);
  assert.equal(partial.points.length, 1);
  const missing = parseGridTable([['1', ''], ['2', '4']], 'xy');
  assert.equal(missing.ok, false);
  assert.match(missing.error, /add a value for y/i);
});
