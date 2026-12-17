/* Builds a standalone, export-ready SVG scatter plot. */

import { formatSig } from './uncertainty.js';

export const FIGURE_WIDTH = 1000;
export const FIGURE_HEIGHT = 640;

const COLORS = {
  paper: '#FFFDF8',
  plot: '#FFFFFF',
  ink: '#17252A',
  muted: '#5B6966',
  grid: '#EAE5DA',
  axis: '#17252A',
  error: '#33464B',
  fit: '#D9552A',
  steep: '#1D7A73',
  shallow: '#7656A3',
};
const SANS = 'Helvetica, Arial, sans-serif';
const SERIF = "Georgia, 'Times New Roman', serif";

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clean(value) {
  return Object.is(value, -0) ? 0 : value;
}

function coord(value) {
  return Number(value.toFixed(2));
}

function wrapTitle(text, maxChars = 56) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Line of best fit'];
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) current = word;
    else if ((current + ' ' + word).length <= maxChars) current += ' ' + word;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > 2) {
    lines.length = 2;
    lines[1] = lines[1].slice(0, maxChars - 1).trimEnd() + '…';
  }
  if (lines[0].length > maxChars) lines[0] = lines[0].slice(0, maxChars - 1) + '…';
  if (lines[1] && lines[1].length > maxChars) lines[1] = lines[1].slice(0, maxChars - 1) + '…';
  return lines;
}

function niceStep(rough) {
  const power = Math.floor(Math.log10(rough));
  const mag = 10 ** power;
  const norm = rough / mag;
  let factor = 1;
  if (norm > 5) factor = 10;
  else if (norm > 2) factor = 5;
  else if (norm > 1) factor = 2;
  return factor * mag;
}

function niceTicks(min, max, target = 6) {
  const span = max - min;
  const step = niceStep(span / target);
  const start = Math.floor(min / step + 1e-10) * step;
  const end = Math.ceil(max / step - 1e-10) * step;
  const count = Math.round((end - start) / step);
  const ticks = [];
  for (let i = 0; i <= count; i += 1) ticks.push(Number((start + i * step).toPrecision(12)));
  return {
    min: Number(start.toPrecision(12)),
    max: Number(end.toPrecision(12)),
    step,
    ticks,
  };
}

function decimalsForStep(step) {
  if (step >= 1) return 0;
  return Math.min(10, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
}

function formatTick(value, step, axisMaxAbs) {
  if (Math.abs(value) < step * 1e-9) return '0';
  let text;
  if (axisMaxAbs >= 1e5 || axisMaxAbs < 1e-3) {
    text = value.toExponential(1).replace('e+', 'e');
  } else {
    text = value.toFixed(decimalsForStep(step));
  }
  return text.replace('-', '−');
}

function pointOnLine(line, x) {
  return line.slope * x + line.intercept;
}

export function buildFigureSVG(analysis, labels = {}) {
  const title = (labels.title || '').trim() || 'Line of best fit';
  const xLabelText = (labels.x || '').trim() || 'x';
  const yLabelText = (labels.y || '').trim() || 'y';

  const W = FIGURE_WIDTH;
  const H = FIGURE_HEIGHT;
  const titleLines = wrapTitle(title, 56);
  const plotLeft = 94;
  const plotRight = W - 38;
  const plotBottom = H - 88;
  const legendY = titleLines.length > 1 ? 96 : 86;
  const plotTop = legendY + 20;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const points = analysis.points;
  const showExtremes =
    analysis.method !== 'none' &&
    analysis.uSlope > 0 &&
    Number.isFinite(analysis.minSlope) &&
    Number.isFinite(analysis.maxSlope);

  const lines = [
    { slope: analysis.slope, intercept: analysis.intercept },
  ];
  if (showExtremes) {
    lines.push(
      { slope: analysis.steepLine.slope, intercept: analysis.steepLine.intercept },
      { slope: analysis.shallowLine.slope, intercept: analysis.shallowLine.intercept }
    );
  }

  const xValues = points.flatMap((point) => [point.x - point.ux, point.x + point.ux]);
  let xLow = Math.min(...xValues);
  let xHigh = Math.max(...xValues);
  if (xHigh - xLow < 1e-12 * Math.max(1, Math.abs(xHigh), Math.abs(xLow))) {
    const delta = Math.abs(xHigh) || 1;
    xLow -= delta * 0.5;
    xHigh += delta * 0.5;
  }
  const xPad = (xHigh - xLow) * 0.06;
  xLow -= xPad;
  xHigh += xPad;

  const yValues = points.flatMap((point) => [point.y - point.uy, point.y + point.uy]);
  for (const line of lines) {
    yValues.push(pointOnLine(line, xLow), pointOnLine(line, xHigh));
  }
  let yLow = Math.min(...yValues);
  let yHigh = Math.max(...yValues);
  if (yHigh - yLow < 1e-12 * Math.max(1, Math.abs(yHigh), Math.abs(yLow))) {
    const delta = Math.abs(yHigh) || 1;
    yLow -= delta * 0.5;
    yHigh += delta * 0.5;
  }
  const yPad = (yHigh - yLow) * 0.07;
  yLow -= yPad;
  yHigh += yPad;

  const xAxis = niceTicks(xLow, xHigh, 7);
  const yAxis = niceTicks(yLow, yHigh, 6);
  const xMin = xAxis.min;
  const xMax = xAxis.max;
  const yMin = yAxis.min;
  const yMax = yAxis.max;
  const xMaxAbs = Math.max(Math.abs(xMin), Math.abs(xMax));
  const yMaxAbs = Math.max(Math.abs(yMin), Math.abs(yMax));

  const sx = (value) => plotLeft + ((value - xMin) / (xMax - xMin)) * plotW;
  const sy = (value) => plotBottom - ((value - yMin) / (yMax - yMin)) * plotH;

  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" fill="${COLORS.paper}"/>`);

  titleLines.forEach((line, index) => {
    const baseline = titleLines.length > 1 ? 36 + index * 26 : 46;
    parts.push(
      `<text x="54" y="${baseline}" font-family="${SERIF}" font-size="23" font-weight="700" fill="${COLORS.ink}">${escapeXml(line)}</text>`
    );
  });

  const legendEntries = [{ label: 'Best-fit line', color: COLORS.fit, dash: null, width: 3.2 }];
  if (showExtremes) {
    legendEntries.push(
      { label: 'Steepest gradient', color: COLORS.steep, dash: '9 6', width: 2.1 },
      { label: 'Shallowest gradient', color: COLORS.shallow, dash: '2.5 5.5', width: 2.1 }
    );
  }
  const legendWidths = legendEntries.map((entry) => 24 + 8 + entry.label.length * 6.55 + 22);
  const legendTotal = legendWidths.reduce((sum, width) => sum + width, 0) - 22;
  let legendX = plotRight - legendTotal;
  legendEntries.forEach((entry, index) => {
    parts.push(
      `<line x1="${coord(legendX)}" y1="${legendY - 4}" x2="${coord(legendX + 24)}" y2="${legendY - 4}" stroke="${entry.color}" stroke-width="${entry.width}"${entry.dash ? ` stroke-dasharray="${entry.dash}" stroke-linecap="round"` : ''}/>`,
      `<text x="${coord(legendX + 32)}" y="${legendY}" font-family="${SANS}" font-size="12.5" fill="${COLORS.muted}">${escapeXml(entry.label)}</text>`
    );
    legendX += legendWidths[index];
  });

  parts.push(
    `<defs><clipPath id="plot-clip"><rect x="${plotLeft}" y="${plotTop}" width="${plotW}" height="${plotH}"/></clipPath></defs>`,
    `<rect x="${plotLeft}" y="${plotTop}" width="${plotW}" height="${plotH}" fill="${COLORS.plot}"/>`
  );

  for (const tick of xAxis.ticks) {
    const x = coord(sx(tick));
    parts.push(
      `<line x1="${x}" y1="${plotTop}" x2="${x}" y2="${plotBottom}" stroke="${COLORS.grid}" stroke-width="1"/>`
    );
  }
  for (const tick of yAxis.ticks) {
    const y = coord(sy(tick));
    parts.push(
      `<line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="${COLORS.grid}" stroke-width="1"/>`
    );
  }

  parts.push('<g clip-path="url(#plot-clip)">');

  for (const point of points) {
    const px = coord(sx(point.x));
    const py = coord(sy(point.y));
    if (point.ux > 0) {
      const left = coord(sx(point.x - point.ux));
      const right = coord(sx(point.x + point.ux));
      parts.push(
        `<line x1="${left}" y1="${py}" x2="${right}" y2="${py}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`,
        `<line x1="${left}" y1="${coord(py - 4.5)}" x2="${left}" y2="${coord(py + 4.5)}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`,
        `<line x1="${right}" y1="${coord(py - 4.5)}" x2="${right}" y2="${coord(py + 4.5)}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`
      );
    }
    if (point.uy > 0) {
      const bottom = coord(sy(point.y - point.uy));
      const top = coord(sy(point.y + point.uy));
      parts.push(
        `<line x1="${px}" y1="${bottom}" x2="${px}" y2="${top}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`,
        `<line x1="${coord(px - 4.5)}" y1="${top}" x2="${coord(px + 4.5)}" y2="${top}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`,
        `<line x1="${coord(px - 4.5)}" y1="${bottom}" x2="${coord(px + 4.5)}" y2="${bottom}" stroke="${COLORS.error}" stroke-width="1.35" opacity="0.85"/>`
      );
    }
  }

  if (showExtremes) {
    const steepX1 = coord(sx(xMin));
    const steepX2 = coord(sx(xMax));
    parts.push(
      `<line x1="${steepX1}" y1="${coord(sy(analysis.steepLine.slope * xMin + analysis.steepLine.intercept))}" x2="${steepX2}" y2="${coord(sy(analysis.steepLine.slope * xMax + analysis.steepLine.intercept))}" stroke="${COLORS.steep}" stroke-width="2.1" stroke-dasharray="9 6" stroke-linecap="round"/>`,
      `<line x1="${steepX1}" y1="${coord(sy(analysis.shallowLine.slope * xMin + analysis.shallowLine.intercept))}" x2="${steepX2}" y2="${coord(sy(analysis.shallowLine.slope * xMax + analysis.shallowLine.intercept))}" stroke="${COLORS.shallow}" stroke-width="2.1" stroke-dasharray="2.5 5.5" stroke-linecap="round"/>`
    );
  }

  parts.push(
    `<line x1="${coord(sx(xMin))}" y1="${coord(sy(analysis.slope * xMin + analysis.intercept))}" x2="${coord(sx(xMax))}" y2="${coord(sy(analysis.slope * xMax + analysis.intercept))}" stroke="${COLORS.fit}" stroke-width="3.2" stroke-linecap="round"/>`
  );

  for (const point of points) {
    parts.push(
      `<circle cx="${coord(sx(point.x))}" cy="${coord(sy(point.y))}" r="4.8" fill="${COLORS.ink}" stroke="#FFFFFF" stroke-width="1.6"/>`
    );
  }
  parts.push('</g>');

  parts.push(
    `<path d="M ${plotLeft} ${plotTop} V ${plotBottom} H ${plotRight}" fill="none" stroke="${COLORS.axis}" stroke-width="1.5"/>`
  );

  for (const tick of xAxis.ticks) {
    const x = coord(sx(tick));
    parts.push(
      `<line x1="${x}" y1="${plotBottom}" x2="${x}" y2="${plotBottom + 5}" stroke="${COLORS.axis}" stroke-width="1.2"/>`,
      `<text x="${x}" y="${plotBottom + 23}" text-anchor="middle" font-family="${SANS}" font-size="12.5" fill="${COLORS.muted}">${escapeXml(formatTick(tick, xAxis.step, xMaxAbs))}</text>`
    );
  }
  for (const tick of yAxis.ticks) {
    const y = coord(sy(tick));
    parts.push(
      `<line x1="${plotLeft - 5}" y1="${y}" x2="${plotLeft}" y2="${y}" stroke="${COLORS.axis}" stroke-width="1.2"/>`,
      `<text x="${plotLeft - 12}" y="${coord(y + 4.2)}" text-anchor="end" font-family="${SANS}" font-size="12.5" fill="${COLORS.muted}">${escapeXml(formatTick(tick, yAxis.step, yMaxAbs))}</text>`
    );
  }

  parts.push(
    `<text x="${coord(plotLeft + plotW / 2)}" y="${H - 24}" text-anchor="middle" font-family="${SANS}" font-size="15" font-weight="600" fill="${COLORS.ink}">${escapeXml(xLabelText)}</text>`,
    `<text transform="rotate(-90 27 ${coord(plotTop + plotH / 2)})" x="27" y="${coord(plotTop + plotH / 2)}" text-anchor="middle" font-family="${SANS}" font-size="15" font-weight="600" fill="${COLORS.ink}">${escapeXml(yLabelText)}</text>`
  );

  const equationSign = analysis.intercept < 0 ? '−' : '+';
  const description = `Scatter plot of ${analysis.n} points with error bars and a line of best fit, y = ${formatSig(analysis.slope, 3)}x ${equationSign} ${formatSig(Math.abs(analysis.intercept), 3)}.`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="figure-title figure-desc">`,
    `<title id="figure-title">${escapeXml(title)}</title>`,
    `<desc id="figure-desc">${escapeXml(description)}</desc>`,
    ...parts,
    '</svg>',
  ].join('');
}
