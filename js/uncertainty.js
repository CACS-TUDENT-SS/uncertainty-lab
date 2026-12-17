/* Table parsing, regression, and uncertainty maths for Uncertainty Lab. */

export const MAX_ROWS = 500;

const NUMERIC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const MODES = {
  xy: { columns: 2, order: ['x', 'y'] },
  xyy: { columns: 3, order: ['x', 'y', 'uy'] },
  xxy: { columns: 3, order: ['x', 'y', 'ux'] },
  xyxy: { columns: 4, order: ['x', 'y', 'ux', 'uy'] },
};

const LAYOUT_TEXT = {
  xy: 'x, y',
  xyy: 'x, y, ±y',
  xxy: 'x, y, ±x',
  xyxy: 'x, y, ±x, ±y',
};

function fail(error) {
  return { ok: false, error };
}

function cleanCell(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .replace(/−/g, '-');
}

function parseNumber(value) {
  const text = cleanCell(value);
  if (!text || !NUMERIC_RE.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function splitWith(line, delimiter) {
  let cells;
  if (delimiter === 'ws2') cells = line.trim().split(/\s{2,}/);
  else if (delimiter === 'ws') cells = line.trim().split(/\s+/);
  else cells = line.split(delimiter);
  cells = cells.map((cell) => cleanCell(cell));
  while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

function detectDelimiter(lines) {
  if (lines.some((line) => line.includes('\t'))) return '\t';
  if (lines.some((line) => line.includes(';'))) return ';';
  if (lines.some((line) => line.includes(','))) return ',';
  const firstTokens = lines[0].trim().split(/\s+/);
  if (firstTokens.length > 1 && firstTokens.every((token) => parseNumber(token) !== null)) return 'ws';
  if (splitWith(lines[0], 'ws2').length > 1) return 'ws2';
  return 'ws';
}

function autoMapping(columnCount) {
  if (columnCount === 2) return 'xy';
  if (columnCount === 3) return 'xyy';
  if (columnCount === 4) return 'xyxy';
  return null;
}

export function parseDataTable(text, mode = 'auto') {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rawLines = source.split(/\r\n|\n|\r/);
  const rows = [];

  rawLines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return;
    rows.push({ text: line.replace(/\u00a0/g, ' '), lineNo: index + 1 });
  });

  if (rows.length === 0) {
    return fail('Paste a table with at least two rows of x and y values.');
  }
  if (rows.length > MAX_ROWS + 1) {
    return fail(`Too many rows. Use ${MAX_ROWS} data rows or fewer.`);
  }

  const delimiter = detectDelimiter(rows.map((row) => row.text.trim()));
  const tableRows = rows.map((row) => ({
    cells: splitWith(row.text, delimiter),
    lineNo: row.lineNo,
  }));

  const combinedErrorRow = tableRows.find((row) => row.cells.some((cell) => /±\s*\d/.test(cell)));
  if (combinedErrorRow) {
    return fail(
      `Line ${combinedErrorRow.lineNo}: remove the ± sign and put each uncertainty in its own column.`
    );
  }

  const firstCells = tableRows[0].cells;
  const firstRowHasNumber = firstCells.some((cell) => parseNumber(cell) !== null);

  let header = null;
  let cursor = 0;
  if (!firstRowHasNumber) {
    header = firstCells.map((cell, index) => cell || `Column ${index + 1}`);
    cursor = 1;
  }

  const expectedColumns = firstCells.length;
  if (expectedColumns < 2 || expectedColumns > 4) {
    return fail(`Use 2 to 4 columns. This table has ${expectedColumns}.`);
  }

  const dataRows = tableRows.slice(cursor);
  if (dataRows.length < 2) {
    return fail(cursor ? 'Add at least two data rows below the header.' : 'Add at least two rows of data.');
  }
  if (dataRows.length > MAX_ROWS) {
    return fail(`Too many rows. Use ${MAX_ROWS} data rows or fewer.`);
  }

  const mapping = mode === 'auto' ? autoMapping(expectedColumns) : mode;
  if (!MODES[mapping]) {
    return fail('Choose a valid column layout.');
  }
  if (MODES[mapping].columns !== expectedColumns) {
    return fail(
      `The layout “${LAYOUT_TEXT[mapping]}” needs ${MODES[mapping].columns} columns, but the table has ${expectedColumns}.`
    );
  }

  const order = MODES[mapping].order;
  const points = [];

  for (const row of dataRows) {
    if (row.cells.length !== expectedColumns) {
      return fail(
        `Line ${row.lineNo} has ${row.cells.length} columns; expected ${expectedColumns}. Check for a missing or extra value.`
      );
    }

    const values = {};
    for (let index = 0; index < order.length; index += 1) {
      const key = order[index];
      const raw = row.cells[index];
      const required = key === 'x' || key === 'y';
      const textValue = cleanCell(raw);

      if (textValue === '') {
        if (required) return fail(`Line ${row.lineNo}, column ${index + 1} is empty.`);
        values[key] = 0;
        continue;
      }
      if (textValue.includes('±')) {
        return fail(`Line ${row.lineNo}: remove the ± sign and put each uncertainty in its own column.`);
      }
      const number = parseNumber(textValue);
      if (number === null) {
        return fail(`Line ${row.lineNo}, column ${index + 1}: “${textValue}” is not a number.`);
      }
      if (!required && number < 0) {
        return fail(`Line ${row.lineNo}: an uncertainty cannot be negative.`);
      }
      values[key] = number;
    }

    points.push({
      x: values.x,
      y: values.y,
      ux: values.ux || 0,
      uy: values.uy || 0,
    });
  }

  return {
    ok: true,
    points,
    headers: header,
    mapping,
    layout: LAYOUT_TEXT[mapping],
    hasXError: points.some((point) => point.ux > 0),
    hasYError: points.some((point) => point.uy > 0),
  };
}

/**
 * Split a pasted clipboard block into rows of cells.
 * A first row with no numbers is treated as a header row and removed.
 * Short rows are padded so a blank trailing uncertainty cell is allowed.
 */
export function splitPastedRows(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const lines = source
    .split(/\r\n|\n|\r/)
    .map((line) => line.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);

  if (lines.length === 0) return fail('The clipboard is empty. Copy your table, then try again.');
  if (lines.some((line) => /±\s*\d/.test(line))) {
    return fail('Remove the ± sign and put each uncertainty in its own column.');
  }

  const delimiter = detectDelimiter(lines);
  let rows = lines.map((line) => splitWith(line, delimiter));
  let headers = null;

  if (rows.length > 1 && !rows[0].some((cell) => parseNumber(cell) !== null)) {
    headers = rows[0].slice();
    rows = rows.slice(1);
  }

  if (rows.length === 0) return fail('Paste at least one data row.');
  if (rows.length > MAX_ROWS) return fail(`Too many rows. Use ${MAX_ROWS} data rows or fewer.`);

  const columnCount = Math.max(headers ? headers.length : 0, ...rows.map((row) => row.length));
  if (columnCount < 2 || columnCount > 4) {
    return fail(`Your paste has ${columnCount} column${columnCount === 1 ? '' : 's'}. Use 2 to 4 columns.`);
  }

  rows = rows.map((row) => {
    const padded = Array.from({ length: columnCount }, (_, index) => String(row[index] ?? '').trim());
    return padded;
  });
  if (headers) {
    headers = Array.from({ length: columnCount }, (_, index) => headers[index] || `Column ${index + 1}`);
  }

  return { ok: true, rows, headers, columnCount };
}

/**
 * Validate and convert the editable sheet grid into points.
 * Blank rows are ignored. Blank uncertainty cells count as 0.
 * Errors include grid row and column indexes so the UI can mark bad cells.
 */
export function parseGridTable(rows, layout) {
  const spec = MODES[layout];
  if (!spec) return { ok: false, error: 'Choose a valid column layout.', errors: [] };
  if (!Array.isArray(rows)) return { ok: false, error: 'The table has no rows.', errors: [] };

  const order = spec.order;
  const nonEmptyIndexes = [];
  rows.forEach((row, rowIndex) => {
    const cells = Array.isArray(row) ? row : [];
    if (cells.some((cell) => cleanCell(cell) !== '')) nonEmptyIndexes.push(rowIndex);
  });

  if (nonEmptyIndexes.length > MAX_ROWS) {
    return { ok: false, error: `Too many rows. Use ${MAX_ROWS} data rows or fewer.`, errors: [], hasData: true };
  }

  const points = [];
  const errors = [];

  for (const rowIndex of nonEmptyIndexes) {
    const rawRow = rows[rowIndex] || [];
    const values = {};
    let rowHasError = false;

    order.forEach((key, columnIndex) => {
      const raw = cleanCell(rawRow[columnIndex]);
      const required = key === 'x' || key === 'y';

      if (raw === '') {
        if (required) {
          errors.push({ row: rowIndex, col: columnIndex, message: `Row ${rowIndex + 1}: add a value for ${key}.` });
          rowHasError = true;
        }
        values[key] = 0;
        return;
      }
      if (raw.includes('±')) {
        errors.push({ row: rowIndex, col: columnIndex, message: `Row ${rowIndex + 1}: remove the ± sign.` });
        rowHasError = true;
        return;
      }
      const number = parseNumber(raw);
      if (number === null) {
        errors.push({ row: rowIndex, col: columnIndex, message: `Row ${rowIndex + 1}: “${raw}” is not a number.` });
        rowHasError = true;
        return;
      }
      if (!required && number < 0) {
        errors.push({ row: rowIndex, col: columnIndex, message: `Row ${rowIndex + 1}: an uncertainty cannot be negative.` });
        rowHasError = true;
        return;
      }
      values[key] = number;
    });

    if (!rowHasError) {
      points.push({ x: values.x, y: values.y, ux: values.ux || 0, uy: values.uy || 0 });
    }
  }

  if (errors.length > 0) {
    return { ok: false, error: errors[0].message, errors, points: [], hasData: true };
  }

  if (points.length < 2) {
    return {
      ok: false,
      errors: [],
      points,
      hasData: nonEmptyIndexes.length > 0,
      notEnough: true,
      error:
        nonEmptyIndexes.length === 0
          ? 'Paste or type at least two rows of data.'
          : 'Add one more complete row of data.',
    };
  }

  return {
    ok: true,
    points,
    layout,
    layoutText: LAYOUT_TEXT[layout],
    hasXError: points.some((point) => point.ux > 0),
    hasYError: points.some((point) => point.uy > 0),
  };
}

function lineThrough(p1, p2) {
  const slope = (p2.y - p1.y) / (p2.x - p1.x);
  return { slope, intercept: p1.y - slope * p1.x };
}

export function computeAnalysis(inputPoints) {
  if (!Array.isArray(inputPoints) || inputPoints.length < 2) {
    throw new Error('Add at least two data points.');
  }

  const points = inputPoints
    .map((point, index) => ({
      x: Number(point.x),
      y: Number(point.y),
      ux: Math.abs(Number(point.ux) || 0),
      uy: Math.abs(Number(point.uy) || 0),
      index,
    }))
    .sort((a, b) => a.x - b.x || a.index - b.index);

  const n = points.length;
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / n;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const point of points) {
    const dx = point.x - meanX;
    const dy = point.y - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (!(sxx > 0)) {
    throw new Error('The x values are all the same. Add points with different x values.');
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;

  let sse = 0;
  for (const point of points) {
    const residual = point.y - (slope * point.x + intercept);
    sse += residual * residual;
  }

  let rSquared;
  if (syy <= 0) rSquared = sse <= 1e-24 ? 1 : 0;
  else rSquared = 1 - sse / syy;
  rSquared = Math.min(1, Math.max(0, rSquared));

  const residualSe = n > 2 ? Math.sqrt(Math.max(0, sse) / (n - 2)) : NaN;
  const seSlope = n > 2 ? residualSe / Math.sqrt(sxx) : NaN;
  const seIntercept = n > 2 ? residualSe * Math.sqrt(1 / n + (meanX * meanX) / sxx) : NaN;

  const hasXError = points.some((point) => point.ux > 0);
  const hasYError = points.some((point) => point.uy > 0);
  const hasErrors = hasXError || hasYError;

  const first = points[0];
  const last = points[n - 1];
  const steepDx = last.x - last.ux - (first.x + first.ux);
  const shallowDx = last.x + last.ux - (first.x - first.ux);

  let method = null;
  let minSlope;
  let maxSlope;
  let uSlope;
  let uIntercept;
  let steepLine;
  let shallowLine;
  let extremeSlopeSource = 'none';

  if (hasErrors && steepDx > 0 && shallowDx > 0) {
    const steep = lineThrough(
      { x: first.x + first.ux, y: first.y - first.uy },
      { x: last.x - last.ux, y: last.y + last.uy }
    );
    const shallow = lineThrough(
      { x: first.x - first.ux, y: first.y + first.uy },
      { x: last.x + last.ux, y: last.y - last.uy }
    );

    if (Number.isFinite(steep.slope) && Number.isFinite(shallow.slope) && steep.slope >= shallow.slope) {
      method = 'minmax';
      extremeSlopeSource = 'minmax';
      steepLine = steep;
      shallowLine = shallow;
      maxSlope = steep.slope;
      minSlope = shallow.slope;
      uSlope = (maxSlope - minSlope) / 2;
      uIntercept = Math.abs(steep.intercept - shallow.intercept) / 2;
    }
  }

  if (!method && Number.isFinite(seSlope) && Number.isFinite(seIntercept)) {
    method = 'leastSquaresSE';
    extremeSlopeSource = 'leastSquaresSE';
    uSlope = seSlope;
    uIntercept = seIntercept;
    maxSlope = slope + uSlope;
    minSlope = slope - uSlope;
    steepLine = { slope: maxSlope, intercept: meanY - maxSlope * meanX };
    shallowLine = { slope: minSlope, intercept: meanY - minSlope * meanX };
  }

  if (!method) {
    method = 'none';
    extremeSlopeSource = 'none';
    uSlope = 0;
    uIntercept = 0;
    maxSlope = slope;
    minSlope = slope;
    steepLine = { slope, intercept };
    shallowLine = { slope, intercept };
  }

  const relativeUncertaintyPct =
    method !== 'none' && Math.abs(slope) > 1e-15 ? (100 * uSlope) / Math.abs(slope) : NaN;

  return {
    points: points.map(({ index, ...point }) => point),
    n,
    meanX,
    meanY,
    slope,
    intercept,
    rSquared,
    sse,
    residualSe,
    seSlope,
    seIntercept,
    hasXError,
    hasYError,
    hasErrors,
    method,
    extremeSlopeSource,
    minSlope,
    maxSlope,
    uSlope,
    uIntercept,
    steepIntercept: steepLine.intercept,
    shallowIntercept: shallowLine.intercept,
    steepLine,
    shallowLine,
    relativeUncertaintyPct,
  };
}

export function cleanZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

export function formatSig(value, sig = 4) {
  if (!Number.isFinite(value)) return '—';
  const cleaned = cleanZero(value);
  if (cleaned === 0) return '0';
  const abs = Math.abs(cleaned);
  if (abs >= 1e7 || abs < 1e-4) {
    return cleaned.toExponential(Math.max(0, sig - 1)).replace('e+', 'e');
  }
  const text = Number(cleaned.toPrecision(sig)).toString();
  return text.includes('e') ? cleaned.toExponential(Math.max(0, sig - 1)).replace('e+', 'e') : text;
}

function toSuperscript(value) {
  const map = { '-': '⁻', '+': '⁺', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  return String(value)
    .split('')
    .map((character) => map[character] || character)
    .join('');
}

export function formatPair(value, uncertainty) {
  if (!Number.isFinite(value)) return { value: '—', unc: '—' };
  if (!Number.isFinite(uncertainty) || uncertainty <= 0) {
    return { value: formatSig(value, 4), unc: '0' };
  }

  const order = Math.floor(Math.log10(Math.abs(uncertainty)));
  let decimals = Math.max(0, -order);
  const factor = 10 ** decimals;
  let roundedU = Math.round(uncertainty * factor) / factor;
  let roundedV = Math.round(value * factor) / factor;

  if (roundedU > 0 && Math.floor(Math.log10(roundedU) + 1e-9) > order) {
    decimals = Math.max(0, decimals - 1);
  }

  if (decimals > 12 || Math.abs(value) >= 1e15) {
    const exponent = Math.floor(Math.log10(Math.abs(uncertainty)));
    const scale = 10 ** exponent;
    let mantissaU = Math.round((uncertainty / scale) * 10) / 10;
    let finalExponent = exponent;
    if (mantissaU >= 10) {
      mantissaU /= 10;
      finalExponent += 1;
    }
    const mantissaV = Math.round((value / 10 ** finalExponent) * 10) / 10;
    const suffix = `×10${toSuperscript(finalExponent)}`;
    return {
      value: `${cleanZero(mantissaV).toFixed(1)}${suffix}`,
      unc: `${cleanZero(mantissaU).toFixed(1)}${suffix}`,
    };
  }

  const usedFactor = 10 ** decimals;
  roundedU = Math.round(uncertainty * usedFactor) / usedFactor;
  roundedV = Math.round(value * usedFactor) / usedFactor;

  const fmt = (number) => cleanZero(number).toFixed(decimals);
  return { value: fmt(roundedV), unc: fmt(roundedU) };
}
