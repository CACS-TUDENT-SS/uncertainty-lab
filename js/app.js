import { computeAnalysis, formatSig, formatPair, splitPastedRows, parseGridTable } from './uncertainty.js';
import { buildFigureSVG, FIGURE_WIDTH, FIGURE_HEIGHT } from './figure.js';

const config = window.LAB_CONFIG || {};

const LAYOUTS = {
  xy: {
    columns: ['x', 'y'],
    text: 'x, y',
    cardName: 'x and y',
    instruction: 'Now paste your data: 2 columns in this order: x, then y.',
  },
  xyy: {
    columns: ['x', 'y', 'uy'],
    text: 'x, y, ±y',
    cardName: 'x, y and ±y',
    instruction: 'Now paste your data: 3 columns in this order: x, y, then ±y.',
  },
  xxy: {
    columns: ['x', 'y', 'ux'],
    text: 'x, y, ±x',
    cardName: 'x, y and ±x',
    instruction: 'Now paste your data: 3 columns in this order: x, y, then ±x.',
  },
  xyxy: {
    columns: ['x', 'y', 'ux', 'uy'],
    text: 'x, y, ±x, ±y',
    cardName: 'x, y, ±x and ±y',
    instruction: 'Now paste your data: 4 columns in this order: x, y, ±x, then ±y.',
  },
};
const LAYOUT_BY_COLUMNS = { 2: 'xy', 3: 'xyy', 4: 'xyxy' };

const COLUMN_INFO = {
  x: { label: 'x', kind: 'measured value', short: 'value' },
  y: { label: 'y', kind: 'measured value', short: 'value' },
  ux: { label: '±x', kind: 'uncertainty in x', short: 'error' },
  uy: { label: '±y', kind: 'uncertainty in y', short: 'error' },
};

const MIN_ROWS = 6;

const EXAMPLES = {
  physics: {
    name: "Physics · Ohm's law",
    layout: 'xyxy',
    xLabel: 'Current, I / A',
    yLabel: 'Potential difference, V / V',
    title: "Ohm's law: V against I",
    rows: [
      ['0.100', '0.51', '0.005', '0.03'],
      ['0.200', '1.00', '0.005', '0.03'],
      ['0.300', '1.49', '0.005', '0.03'],
      ['0.400', '2.02', '0.005', '0.03'],
      ['0.500', '2.49', '0.005', '0.03'],
      ['0.600', '3.01', '0.005', '0.03'],
    ],
  },
  chemistry: {
    name: 'Chemistry · Beer–Lambert',
    layout: 'xyxy',
    xLabel: 'Concentration, c / mol dm⁻³',
    yLabel: 'Absorbance, A',
    title: 'Beer–Lambert law: A against c',
    rows: [
      ['0.020', '0.112', '0.001', '0.006'],
      ['0.040', '0.225', '0.001', '0.006'],
      ['0.060', '0.329', '0.001', '0.006'],
      ['0.080', '0.442', '0.001', '0.006'],
      ['0.100', '0.548', '0.001', '0.006'],
      ['0.120', '0.651', '0.001', '0.006'],
    ],
  },
};

const $ = (id) => document.getElementById(id);

const els = {
  layoutInputs: Array.from(document.querySelectorAll('input[name="layout"]')),
  clearBtn: $('clearBtn'),
  exampleButtons: Array.from(document.querySelectorAll('[data-example]')),
  sheetPlaceholder: $('sheetPlaceholder'),
  sheetWrap: $('sheetWrap'),
  sheetTable: $('sheetTable'),
  pasteInstruction: $('pasteInstruction'),
  pasteBannerDetail: $('pasteBannerDetail'),
  clipboardBtn: $('clipboardBtn'),
  addRowBtn: $('addRowBtn'),
  dataStatus: $('dataStatus'),
  layoutChip: $('layoutChip'),
  parseError: $('parseError'),
  sheetNotice: $('sheetNotice'),
  xLabel: $('xLabel'),
  yLabel: $('yLabel'),
  figureTitle: $('figureTitle'),
  resultsContent: $('resultsContent'),
  emptyState: $('emptyState'),
  emptyEyebrow: $('emptyEyebrow'),
  emptyTitle: $('emptyTitle'),
  emptyMessage: $('emptyMessage'),
  equation: $('equation'),
  equationNote: $('equationNote'),
  methodBadge: $('methodBadge'),
  slopeValue: $('slopeValue'),
  slopeUnc: $('slopeUnc'),
  slopeSub: $('slopeSub'),
  interceptValue: $('interceptValue'),
  interceptUnc: $('interceptUnc'),
  interceptSub: $('interceptSub'),
  r2Value: $('r2Value'),
  r2Sub: $('r2Sub'),
  figureMount: $('figureMount'),
  figureCaption: $('figureCaption'),
  exportPng: $('exportPng'),
  exportSvg: $('exportSvg'),
  wSlope: $('wSlope'),
  wMax: $('wMax'),
  wMin: $('wMin'),
  wUM: $('wUM'),
  wRel: $('wRel'),
  wIntercept: $('wIntercept'),
  wCSteep: $('wCSteep'),
  wCShallow: $('wCShallow'),
  wUC: $('wUC'),
  wSeSlope: $('wSeSlope'),
  wSeIntercept: $('wSeIntercept'),
  methodNote: $('methodNote'),
  guideDialog: $('guideDialog'),
  feedbackDialog: $('feedbackDialog'),
  feedbackBody: $('feedbackBody'),
  feedbackBtn: $('feedbackBtn'),
  toast: $('toast'),
};

const state = {
  layout: null,
  rows: [],
  currentExample: null,
  autoLabels: true,
  analysis: null,
  figureSvg: '',
  analysisTimer: null,
  lastTrackedKey: '',
  analytics: {
    enabled: false,
    ready: false,
    queue: [],
  },
};

/* ---------- Analytics (GoatCounter, optional) ---------- */

function sendAnalyticsEvent(payload) {
  try {
    window.goatcounter.count(payload);
  } catch (error) {
    /* Analytics must never break the tool. */
  }
}

function setupAnalytics() {
  const endpoint = String(config.analytics?.goatcounterUrl || '').trim();
  if (!endpoint || !/^https?:\/\//i.test(endpoint) || location.protocol === 'file:') return;

  state.analytics.enabled = true;
  window.goatcounter = window.goatcounter || {};

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://gc.zgo.at/count.js';
  script.dataset.goatcounter = endpoint;
  script.dataset.goatcounterSettings = JSON.stringify({ allow_local: false });
  script.addEventListener('load', () => {
    state.analytics.ready = true;
    const queued = state.analytics.queue.splice(0);
    queued.forEach(sendAnalyticsEvent);
  });
  script.addEventListener('error', () => {
    state.analytics.queue.length = 0;
  });
  document.head.appendChild(script);
}

function trackEvent(name, title) {
  if (!state.analytics.enabled) return;
  const payload = {
    path: `/events/${name}`,
    title: title || name,
    event: true,
    no_session: true,
  };
  if (state.analytics.ready && window.goatcounter && typeof window.goatcounter.count === 'function') {
    sendAnalyticsEvent(payload);
  } else {
    state.analytics.queue.push(payload);
  }
}

function scheduleAnalysisEvent(result) {
  if (!state.analytics.enabled) return;
  const key = `${state.layout}|${result.points.map((point) => `${point.x},${point.y},${point.ux},${point.uy}`).join(';')}`;
  clearTimeout(state.analysisTimer);
  state.analysisTimer = setTimeout(() => {
    if (key === state.lastTrackedKey) return;
    state.lastTrackedKey = key;
    trackEvent('analysis-complete', 'Analysis updated');
  }, 1200);
}

/* ---------- Small UI helpers ---------- */

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 2800);
}

function prettyMinus(text) {
  return String(text).replace(/-/g, '−');
}

function pluralRows(count) {
  return `${count} row${count === 1 ? '' : 's'}`;
}

function slugify(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function openDialog(dialog) {
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function closeDialog(dialog) {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function applyLabels(x, y, title) {
  els.xLabel.value = x;
  els.yLabel.value = y;
  els.figureTitle.value = title;
}

function updateExampleButtons() {
  els.exampleButtons.forEach((button) => {
    const active = button.dataset.example === state.currentExample;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function showSheetNotice(message, kind = 'info') {
  els.sheetNotice.textContent = message;
  els.sheetNotice.dataset.kind = kind;
  els.sheetNotice.hidden = false;
}

function clearSheetNotice() {
  els.sheetNotice.hidden = true;
  els.sheetNotice.textContent = '';
}

/* ---------- Sheet state ---------- */

function blankRow() {
  return LAYOUTS[state.layout].columns.map(() => '');
}

function hasAnyData() {
  return state.rows.some((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
}

function ensureSheetShape() {
  if (!state.layout) return;
  const columnCount = LAYOUTS[state.layout].columns.length;
  state.rows = state.rows.map((row) =>
    Array.from({ length: columnCount }, (_, index) => String(row?.[index] ?? ''))
  );
  while (state.rows.length < MIN_ROWS) state.rows.push(blankRow());
}

function syncLayoutInputs() {
  els.layoutInputs.forEach((input) => {
    input.checked = input.value === state.layout;
  });
}

function updateSheetChrome() {
  const hasLayout = Boolean(state.layout);
  els.sheetPlaceholder.hidden = hasLayout;
  els.sheetWrap.hidden = !hasLayout;
  els.xLabel.disabled = !hasLayout;
  els.yLabel.disabled = !hasLayout;
  els.figureTitle.disabled = !hasLayout;
  els.clearBtn.disabled = !hasLayout || !hasAnyData();

  if (!hasLayout) return;
  const layout = LAYOUTS[state.layout];
  els.pasteInstruction.textContent = layout.instruction;
  els.pasteBannerDetail.textContent =
    'Use the button, or click any cell and press Ctrl/⌘+V. A header row is skipped.';
  els.layoutChip.textContent = layout.text;
}

function setCellValidity(errors = []) {
  els.sheetTable.querySelectorAll('input.cell-input').forEach((input) => {
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  });
  for (const error of errors) {
    const input = els.sheetTable.querySelector(
      `input.cell-input[data-row="${error.row}"][data-col="${error.col}"]`
    );
    if (input) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'parseError');
    }
  }
}

function renderSheet() {
  const table = els.sheetTable;
  table.replaceChildren();
  if (!state.layout) return;

  ensureSheetShape();
  const columns = LAYOUTS[state.layout].columns;

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');

  const corner = document.createElement('th');
  corner.scope = 'col';
  corner.className = 'sheet-corner';
  corner.setAttribute('aria-label', 'Row number');
  corner.textContent = '#';
  headRow.appendChild(corner);

  columns.forEach((key) => {
    const info = COLUMN_INFO[key];
    const th = document.createElement('th');
    th.scope = 'col';
    th.className = info.short === 'error' ? 'sheet-th sheet-th-error' : 'sheet-th';
    const label = document.createElement('span');
    label.className = 'sheet-col-label';
    label.textContent = info.label;
    const kind = document.createElement('span');
    kind.className = 'sheet-col-kind';
    kind.textContent = info.short;
    th.append(label, kind);
    headRow.appendChild(th);
  });

  const actionHead = document.createElement('th');
  actionHead.scope = 'col';
  actionHead.className = 'sheet-action-head';
  const actionSr = document.createElement('span');
  actionSr.className = 'sr-only';
  actionSr.textContent = 'Row actions';
  actionHead.appendChild(actionSr);
  headRow.appendChild(actionHead);
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  state.rows.forEach((row, rowIndex) => {
    const tr = document.createElement('tr');

    const rowHead = document.createElement('th');
    rowHead.scope = 'row';
    rowHead.className = 'sheet-row-num';
    rowHead.textContent = String(rowIndex + 1);
    tr.appendChild(rowHead);

    columns.forEach((key, colIndex) => {
      const td = document.createElement('td');
      td.className = 'sheet-cell';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cell-input';
      input.value = row[colIndex] ?? '';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.dataset.row = String(rowIndex);
      input.dataset.col = String(colIndex);
      input.setAttribute(
        'aria-label',
        `Row ${rowIndex + 1}, ${COLUMN_INFO[key].label} (${COLUMN_INFO[key].kind})`
      );
      td.appendChild(input);
      tr.appendChild(td);
    });

    const actionCell = document.createElement('td');
    actionCell.className = 'sheet-cell-action';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'row-delete';
    remove.dataset.deleteRow = String(rowIndex);
    remove.title = 'Delete row';
    remove.setAttribute('aria-label', `Delete row ${rowIndex + 1}`);
    remove.textContent = '×';
    actionCell.appendChild(remove);
    tr.appendChild(actionCell);

    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
}

function focusCell(rowIndex, colIndex) {
  const input = els.sheetTable.querySelector(
    `input.cell-input[data-row="${rowIndex}"][data-col="${colIndex}"]`
  );
  if (input) {
    input.focus({ preventScroll: false });
    input.select();
  }
}

function moveCell(rowIndex, colIndex, rowDelta, colDelta) {
  if (!state.layout) return;
  const columnCount = LAYOUTS[state.layout].columns.length;
  let nextRow = rowIndex + rowDelta;
  let nextCol = colIndex + colDelta;

  if (nextRow < 0) nextRow = 0;
  if (nextCol < 0) nextCol = 0;
  if (nextCol >= columnCount) nextCol = columnCount - 1;

  if (nextRow >= state.rows.length) {
    state.rows.push(blankRow());
    renderSheet();
    els.clearBtn.disabled = !hasAnyData();
  }
  focusCell(nextRow, nextCol);
}

/* ---------- Layout choice ---------- */

function chooseLayout(layoutId) {
  const next = LAYOUTS[layoutId];
  if (!next) return;
  if (state.layout === layoutId) return;

  const previous = state.layout;

  if (!previous) {
    state.layout = layoutId;
    state.rows = Array.from({ length: MIN_ROWS }, () => blankRow());
    if (state.autoLabels) applyLabels('x', 'y', 'Line of best fit');
  } else {
    const oldColumns = LAYOUTS[previous].columns;
    const newColumns = next.columns;
    const bothThree = oldColumns.length === 3 && newColumns.length === 3;
    const oldError = oldColumns.slice(2).join(',');
    const newError = newColumns.slice(2).join(',');
    let dropped = false;
    let nextRows;

    if (bothThree && oldError !== newError) {
      nextRows = state.rows.map((row) => [row[0] ?? '', row[1] ?? '', row[2] ?? '']);
    } else {
      nextRows = state.rows.map((row) =>
        newColumns.map((key) => {
          const oldIndex = oldColumns.indexOf(key);
          return oldIndex >= 0 ? row[oldIndex] ?? '' : '';
        })
      );
      state.rows.forEach((row) => {
        oldColumns.forEach((key, index) => {
          if (!newColumns.includes(key) && String(row[index] ?? '').trim() !== '') dropped = true;
        });
      });
    }

    state.layout = layoutId;
    state.rows = nextRows;
    ensureSheetShape();
    state.currentExample = null;
    updateExampleButtons();
    clearSheetNotice();

    if (dropped) showToast(`Removed columns that are not in “${next.cardName}”`);
  }

  syncLayoutInputs();
  updateSheetChrome();
  clearSheetNotice();
  renderSheet();
  run({ shouldTrack: hasAnyData() });
}

/* ---------- Empty, error, and incomplete states ---------- */

function resetResultState() {
  clearTimeout(state.analysisTimer);
  state.analysis = null;
  state.figureSvg = '';
  els.resultsContent.hidden = true;
  els.emptyState.hidden = false;
  els.exportPng.disabled = true;
  els.exportSvg.disabled = true;
}

function showNoLayout() {
  resetResultState();
  els.emptyEyebrow.textContent = 'Waiting for data';
  els.emptyTitle.textContent = 'Choose a layout to begin.';
  els.emptyMessage.textContent =
    'Pick the table layout above. Then paste or type your data. You can also load an example.';
  els.parseError.hidden = true;
  els.parseError.textContent = '';
  els.dataStatus.textContent = 'No data yet';
  els.dataStatus.dataset.state = 'idle';
  els.layoutChip.textContent = '—';
  clearSheetNotice();
  setCellValidity([]);
  updateSheetChrome();
}

function showGridIncomplete(result) {
  resetResultState();
  const count = result.points.length;
  els.emptyEyebrow.textContent = count === 0 ? 'Waiting for data' : 'One row so far';
  els.emptyTitle.textContent = count === 0 ? 'Your fit will appear here.' : 'Add a little more data.';
  els.emptyMessage.textContent =
    count === 0
      ? 'Paste or type at least two complete rows in the table. The regression, error bars, and figure will appear here.'
      : 'You have one complete row. Add at least one more complete row to calculate the fit.';
  els.dataStatus.textContent = count === 0 ? 'No data yet' : '1 row entered';
  els.dataStatus.dataset.state = 'idle';
  els.parseError.hidden = true;
  els.parseError.textContent = '';
  els.clearBtn.disabled = !hasAnyData();
  setCellValidity([]);
}

function showGridError(message, errors = []) {
  resetResultState();
  const suffix = errors.length > 1 ? ` ${errors.length} cells need attention.` : '';
  const fullMessage = `${message}${suffix}`;
  els.emptyEyebrow.textContent = 'Data check';
  els.emptyTitle.textContent = 'Check your table.';
  els.emptyMessage.textContent = fullMessage;
  els.dataStatus.textContent = 'Check the table';
  els.dataStatus.dataset.state = 'error';
  els.parseError.textContent = fullMessage;
  els.parseError.hidden = false;
  els.clearBtn.disabled = !hasAnyData();
  setCellValidity(errors);
}

/* ---------- Results ---------- */

function renderAnalysis(analysis) {
  const hasU = analysis.method !== 'none';
  const slopePair = formatPair(analysis.slope, analysis.uSlope);
  const interceptPair = formatPair(analysis.intercept, analysis.uIntercept);

  const slopeText = prettyMinus(formatSig(analysis.slope, 4));
  const interceptAbs = prettyMinus(formatSig(Math.abs(analysis.intercept), 4));
  const sign = analysis.intercept < 0 ? '−' : '+';
  els.equation.textContent = `y = ${slopeText}x ${sign} ${interceptAbs}`;
  els.equationNote.textContent = `${pluralRows(analysis.n)} · ordinary least-squares fit`;

  const methodLabels = {
    minmax: 'Min/max gradients',
    leastSquaresSE: 'Least-squares SE',
    none: 'No uncertainty estimate',
  };
  els.methodBadge.textContent = methodLabels[analysis.method];
  els.methodBadge.dataset.method = analysis.method;

  els.slopeValue.textContent = slopePair.value;
  els.slopeUnc.textContent = hasU ? slopePair.unc : '—';
  els.interceptValue.textContent = interceptPair.value;
  els.interceptUnc.textContent = hasU ? interceptPair.unc : '—';

  if (analysis.method === 'minmax') {
    els.slopeSub.innerHTML = 'u<sub>m</sub> = (m<sub>max</sub> − m<sub>min</sub>) / 2';
    els.interceptSub.innerHTML = 'u<sub>c</sub> from the two extreme lines';
  } else if (analysis.method === 'leastSquaresSE') {
    els.slopeSub.innerHTML = 'u<sub>m</sub> = least-squares standard error';
    els.interceptSub.innerHTML = 'u<sub>c</sub> = least-squares standard error';
  } else {
    els.slopeSub.textContent = 'Add error bars or more points';
    els.interceptSub.textContent = 'Not enough information to estimate';
  }

  els.r2Value.textContent = analysis.rSquared.toFixed(4);
  els.r2Sub.textContent = 'Closer to 1 means a stronger linear fit.';

  els.wSlope.textContent = prettyMinus(formatSig(analysis.slope, 5));
  els.wMax.textContent = prettyMinus(formatSig(analysis.maxSlope, 5));
  els.wMin.textContent = prettyMinus(formatSig(analysis.minSlope, 5));
  els.wUM.textContent = hasU ? prettyMinus(formatSig(analysis.uSlope, 4)) : '—';
  els.wRel.textContent = Number.isFinite(analysis.relativeUncertaintyPct)
    ? `${prettyMinus(formatSig(analysis.relativeUncertaintyPct, 3))}%`
    : '—';
  els.wIntercept.textContent = prettyMinus(formatSig(analysis.intercept, 5));
  els.wCSteep.textContent = prettyMinus(formatSig(analysis.steepIntercept, 5));
  els.wCShallow.textContent = prettyMinus(formatSig(analysis.shallowIntercept, 5));
  els.wUC.textContent = hasU ? prettyMinus(formatSig(analysis.uIntercept, 4)) : '—';
  els.wSeSlope.textContent = Number.isFinite(analysis.seSlope)
    ? prettyMinus(formatSig(analysis.seSlope, 4))
    : '—';
  els.wSeIntercept.textContent = Number.isFinite(analysis.seIntercept)
    ? prettyMinus(formatSig(analysis.seIntercept, 4))
    : '—';

  if (analysis.method === 'minmax') {
    els.methodNote.textContent =
      'Steepest and shallowest lines join the opposite inward edges of the first and last error bars, after sorting by x. Slope uncertainty is half the gap between their gradients. Intercept uncertainty is half the gap between the y-intercepts of those two lines. The regression itself treats every point equally.';
  } else if (analysis.method === 'leastSquaresSE') {
    els.methodNote.textContent =
      'The table has no usable error bars for the endpoint method, so the tool uses the least-squares standard error instead. The dashed lines show m ± u_m, anchored at the centroid of the data. This needs at least three points.';
  } else {
    els.methodNote.textContent =
      'There are no error bars to propagate, and two points are not enough for a standard error. Add uncertainty columns, or add at least three points.';
  }

  els.figureMount.innerHTML = state.figureSvg = buildFigureSVG(analysis, {
    title: els.figureTitle.value,
    x: els.xLabel.value,
    y: els.yLabel.value,
  });

  const showExtremes = analysis.method !== 'none' && analysis.uSlope > 0;
  let caption = `${pluralRows(analysis.n)}. `;
  caption += analysis.hasErrors
    ? 'Error bars show the ± uncertainties from the table. '
    : 'No error bars were supplied. ';
  caption += 'The solid line is the least-squares best fit. ';
  if (showExtremes && analysis.method === 'minmax') {
    caption +=
      'Dashed lines mark the steepest and shallowest gradients through the endpoint error bars.';
  } else if (showExtremes) {
    caption += 'Dashed lines mark m ± u_m from the least-squares standard error.';
  } else {
    caption += 'Add uncertainty columns to see error bars and min/max gradients.';
  }
  els.figureCaption.textContent = caption;

  els.emptyState.hidden = true;
  els.resultsContent.hidden = false;
  els.exportPng.disabled = false;
  els.exportSvg.disabled = false;
}

function run({ shouldTrack = false } = {}) {
  clearTimeout(state.analysisTimer);

  if (!state.layout) {
    showNoLayout();
    return;
  }

  els.clearBtn.disabled = !hasAnyData();
  const result = parseGridTable(state.rows, state.layout);

  if (!result.ok) {
    if (result.notEnough) showGridIncomplete(result);
    else showGridError(result.error, result.errors || []);
    return;
  }

  let analysis;
  try {
    analysis = computeAnalysis(result.points);
  } catch (error) {
    showGridError(error.message, []);
    return;
  }

  state.analysis = analysis;
  setCellValidity([]);
  els.parseError.hidden = true;
  els.parseError.textContent = '';
  els.dataStatus.textContent = `${pluralRows(analysis.n)} ready`;
  els.dataStatus.dataset.state = 'ok';
  renderAnalysis(analysis);

  if (shouldTrack) scheduleAnalysisEvent(result);
}

/* ---------- Grid input and pasting ---------- */

function pasteTextIntoSheet(text, { startRow = 0, startCol = 0 } = {}) {
  if (!state.layout) {
    showToast('Choose a layout first.');
    return;
  }

  const parsed = splitPastedRows(text);
  if (!parsed.ok) {
    showSheetNotice(parsed.error, 'error');
    return;
  }

  const currentLayout = LAYOUTS[state.layout];
  let targetLayoutId = state.layout;
  let layoutChanged = false;

  if (parsed.columnCount !== currentLayout.columns.length) {
    targetLayoutId = LAYOUT_BY_COLUMNS[parsed.columnCount];
    layoutChanged = targetLayoutId !== state.layout;
  }

  const pastedRows = parsed.rows.map((row) =>
    Array.from({ length: parsed.columnCount }, (_, index) => String(row[index] ?? '').trim())
  );

  const replaceAll = layoutChanged || (startRow === 0 && startCol === 0);
  let focusRow = 0;
  let focusCol = 0;

  if (replaceAll) {
    if (layoutChanged) {
      state.layout = targetLayoutId;
      syncLayoutInputs();
    }
    state.rows = pastedRows.map((row) => row.slice());
  } else {
    if (startCol + parsed.columnCount > currentLayout.columns.length) {
      showSheetNotice(
        'That paste is wider than the remaining columns. Start in the first column.',
        'error'
      );
      return;
    }
    pastedRows.forEach((pastedRow, rowOffset) => {
      const targetRow = startRow + rowOffset;
      while (state.rows.length <= targetRow) state.rows.push(blankRow());
      if (!state.rows[targetRow]) state.rows[targetRow] = blankRow();
      pastedRow.forEach((value, colOffset) => {
        state.rows[targetRow][startCol + colOffset] = value;
      });
    });
    focusRow = startRow;
    focusCol = startCol;
  }

  ensureSheetShape();

  if (replaceAll && state.autoLabels) {
    if (parsed.headers) {
      applyLabels(parsed.headers[0] || 'x', parsed.headers[1] || 'y', 'Line of best fit');
    } else {
      applyLabels('x', 'y', 'Line of best fit');
    }
  }

  state.currentExample = null;
  updateExampleButtons();
  updateSheetChrome();
  renderSheet();
  clearSheetNotice();

  const messages = [];
  if (layoutChanged) {
    messages.push(`Layout switched to ${LAYOUTS[targetLayoutId].text} to fit ${parsed.columnCount} columns.`);
  }
  if (parsed.headers) messages.push('Header row skipped.');
  messages.push(`${pluralRows(pastedRows.length)} pasted.`);
  showSheetNotice(messages.join(' '), 'info');

  run({ shouldTrack: true });
  focusCell(focusRow, focusCol);
}

async function pasteFromClipboard() {
  if (!state.layout) {
    showToast('Choose a layout first.');
    return;
  }
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      throw new Error('Clipboard access is not supported.');
    }
    const text = await navigator.clipboard.readText();
    if (!text.trim()) {
      showSheetNotice('Your clipboard has no text. Copy your table, then try again.', 'error');
      return;
    }
    pasteTextIntoSheet(text, { startRow: 0, startCol: 0 });
  } catch (error) {
    showSheetNotice(
      'Clipboard access was blocked. Click any cell in the table and press Ctrl/⌘+V instead.',
      'error'
    );
  }
}

function addRow() {
  if (!state.layout) return;
  const rowIndex = state.rows.length;
  state.rows.push(blankRow());
  state.currentExample = null;
  updateExampleButtons();
  clearSheetNotice();
  renderSheet();
  els.clearBtn.disabled = !hasAnyData();
  run();
  focusCell(rowIndex, 0);
}

function deleteRow(rowIndex) {
  if (!state.layout || rowIndex < 0 || rowIndex >= state.rows.length) return;
  state.rows.splice(rowIndex, 1);
  ensureSheetShape();
  state.currentExample = null;
  updateExampleButtons();
  clearSheetNotice();
  renderSheet();
  els.clearBtn.disabled = !hasAnyData();
  run({ shouldTrack: true });
  focusCell(Math.min(rowIndex, state.rows.length - 1), 0);
}

function clearData() {
  if (!state.layout) return;
  state.rows = Array.from({ length: MIN_ROWS }, () => blankRow());
  state.currentExample = null;
  updateExampleButtons();
  if (state.autoLabels) applyLabels('x', 'y', 'Line of best fit');
  clearSheetNotice();
  updateSheetChrome();
  renderSheet();
  run();
  focusCell(0, 0);
}

/* ---------- Examples and actions ---------- */

function loadExample(key, { track = true } = {}) {
  const example = EXAMPLES[key];
  if (!example) return;

  state.layout = example.layout;
  state.rows = example.rows.map((row) => row.slice());
  state.currentExample = key;
  state.autoLabels = true;
  applyLabels(example.xLabel, example.yLabel, example.title);
  syncLayoutInputs();
  updateSheetChrome();
  clearSheetNotice();
  renderSheet();
  updateExampleButtons();
  run({ shouldTrack: track });

  if (track) trackEvent(`example-${key}`, `Example loaded: ${example.name}`);
}

function exportBaseName() {
  return slugify(els.figureTitle.value) || 'uncertainty-figure';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSVG() {
  if (!state.figureSvg) return;
  const source = `<?xml version="1.0" encoding="UTF-8"?>\n${state.figureSvg}`;
  downloadBlob(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }), `${exportBaseName()}.svg`);
  trackEvent('export-svg', 'Figure exported as SVG');
  showToast('SVG figure downloaded');
}

function exportPNG() {
  if (!state.figureSvg) return;
  const source = `<?xml version="1.0" encoding="UTF-8"?>\n${state.figureSvg}`;
  const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const image = new Image();

  image.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = FIGURE_WIDTH * scale;
    canvas.height = FIGURE_HEIGHT * scale;
    const context = canvas.getContext('2d');
    if (!context) {
      URL.revokeObjectURL(url);
      showToast('Could not render the PNG. Try SVG instead.');
      return;
    }
    context.fillStyle = '#FFFDF8';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('Could not render the PNG. Try SVG instead.');
        return;
      }
      downloadBlob(blob, `${exportBaseName()}.png`);
      trackEvent('export-png', 'Figure exported as PNG');
      showToast('PNG figure downloaded');
    }, 'image/png');
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    showToast('Could not render the PNG. Try SVG instead.');
  };

  image.src = url;
}

/* ---------- Feedback ---------- */

function normaliseTallyId(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/tally\.so\/(?:r|embed)\/([A-Za-z0-9]+)/i);
  return match ? match[1] : raw.replace(/[^A-Za-z0-9]/g, '');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderFeedbackBody() {
  const body = els.feedbackBody;
  body.replaceChildren();

  const tallyId = normaliseTallyId(config.feedback?.tallyFormId);
  const contactEmail = String(config.feedback?.contactEmail || '').trim();
  const repoUrl = String(config.project?.repoUrl || '').trim();

  if (tallyId) {
    body.appendChild(
      el(
        'p',
        'feedback-lead',
        'Tell us what worked and what did not. The form takes about a minute and opens in a new tab.'
      )
    );
    const link = el('a', 'btn btn-primary feedback-link', 'Open feedback form ↗');
    link.href = `https://tally.so/r/${encodeURIComponent(tallyId)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.addEventListener('click', () => trackEvent('feedback-form-open', 'Feedback form opened'));
    body.appendChild(link);
    body.appendChild(
      el(
        'p',
        'feedback-fineprint',
        'The form is hosted by Tally. Your table data stays in this browser and is not sent with your feedback.'
      )
    );
    return;
  }

  body.appendChild(el('p', 'feedback-lead', 'Feedback is not connected yet.'));
  const callout = el('div', 'callout');
  callout.appendChild(
    el(
      'p',
      '',
      'The site owner can connect a free Tally form in config.js. Until then, use one of the links below if they are set.'
    )
  );
  body.appendChild(callout);

  const actions = el('div', 'feedback-actions');
  if (contactEmail) {
    const mail = el('a', 'btn btn-primary', 'Email feedback');
    mail.href = `mailto:${contactEmail}?subject=Uncertainty%20Lab%20feedback`;
    actions.appendChild(mail);
  }
  if (repoUrl) {
    const issue = el('a', 'btn btn-outline', 'Open a GitHub issue ↗');
    issue.href = `${repoUrl.replace(/\/+$/, '')}/issues/new`;
    issue.target = '_blank';
    issue.rel = 'noopener noreferrer';
    actions.appendChild(issue);
  }
  if (actions.childElementCount > 0) body.appendChild(actions);

  body.appendChild(
    el(
      'p',
      'feedback-fineprint',
      'Owner setup: create a form at tally.so, then put its ID in config.js under feedback.tallyFormId.'
    )
  );
}

/* ---------- Events ---------- */

els.layoutInputs.forEach((input) => {
  input.addEventListener('change', () => {
    if (input.checked) chooseLayout(input.value);
  });
});

els.exampleButtons.forEach((button) => {
  button.addEventListener('click', () => loadExample(button.dataset.example));
});

els.clearBtn.addEventListener('click', clearData);

els.clipboardBtn.addEventListener('click', pasteFromClipboard);

els.addRowBtn.addEventListener('click', addRow);

els.sheetTable.addEventListener('input', (event) => {
  const input = event.target.closest?.('input.cell-input');
  if (!input || !state.layout) return;
  const rowIndex = Number(input.dataset.row);
  const colIndex = Number(input.dataset.col);
  if (!state.rows[rowIndex]) return;

  state.rows[rowIndex][colIndex] = input.value;
  if (state.currentExample) {
    state.currentExample = null;
    updateExampleButtons();
  }
  els.clearBtn.disabled = !hasAnyData();
  clearSheetNotice();
  run({ shouldTrack: true });
});

els.sheetTable.addEventListener('keydown', (event) => {
  const input = event.target.closest?.('input.cell-input');
  if (!input) return;
  const rowIndex = Number(input.dataset.row);
  const colIndex = Number(input.dataset.col);

  if (event.key === 'Enter') {
    event.preventDefault();
    moveCell(rowIndex, colIndex, event.shiftKey ? -1 : 1, 0);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveCell(rowIndex, colIndex, 1, 0);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveCell(rowIndex, colIndex, -1, 0);
  } else if (
    event.key === 'ArrowLeft' &&
    input.selectionStart === 0 &&
    input.selectionEnd === 0
  ) {
    event.preventDefault();
    moveCell(rowIndex, colIndex, 0, -1);
  } else if (
    event.key === 'ArrowRight' &&
    input.selectionStart === input.value.length &&
    input.selectionEnd === input.value.length
  ) {
    event.preventDefault();
    moveCell(rowIndex, colIndex, 0, 1);
  }
});

els.sheetTable.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-delete-row]');
  if (!button) return;
  deleteRow(Number(button.dataset.deleteRow));
});

els.sheetTable.addEventListener('paste', (event) => {
  const input = event.target.closest?.('input.cell-input');
  if (!input) return;
  const text = event.clipboardData?.getData('text/plain') ?? '';
  if (!text.trim()) return;
  event.preventDefault();
  event.stopPropagation();
  pasteTextIntoSheet(text, {
    startRow: Number(input.dataset.row),
    startCol: Number(input.dataset.col),
  });
});

document.addEventListener('paste', (event) => {
  if (!state.layout || event.defaultPrevented) return;
  const target = event.target;
  if (target instanceof Element) {
    if (target.closest('dialog')) return;
    if (target.closest('input.cell-input')) return;
    if (target.closest('input[type="text"], textarea')) return;
  }
  const text = event.clipboardData?.getData('text/plain') ?? '';
  if (!text.trim()) return;
  event.preventDefault();
  pasteTextIntoSheet(text, { startRow: 0, startCol: 0 });
});

for (const input of [els.xLabel, els.yLabel, els.figureTitle]) {
  input.addEventListener('input', () => {
    state.autoLabels = false;
    run();
  });
}

els.exportPng.addEventListener('click', exportPNG);
els.exportSvg.addEventListener('click', exportSVG);

document.querySelectorAll('[data-open-guide]').forEach((button) => {
  button.addEventListener('click', () => {
    openDialog(els.guideDialog);
    trackEvent('method-notes-open', 'Method notes opened');
  });
});

document.querySelectorAll('[data-close-dialog]').forEach((button) => {
  button.addEventListener('click', () => closeDialog(button.closest('dialog')));
});

for (const dialog of [els.guideDialog, els.feedbackDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
}

els.feedbackBtn.addEventListener('click', () => {
  renderFeedbackBody();
  openDialog(els.feedbackDialog);
  trackEvent('feedback-open', 'Feedback opened');
});

/* ---------- Start ---------- */

setupAnalytics();
updateExampleButtons();
syncLayoutInputs();
showNoLayout();
