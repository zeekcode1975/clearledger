import { formatMoney, escapeHtml } from './api.js';

// ==================== CHART COLOR TOKENS ====================
// Reflect palette: emerald → sage ramp only (no purple/blue/red/amber series).
const CATEGORY_COLORS = [
  '#34f58b',
  '#10b981',
  '#a7f3d0',
  '#059669',
  '#6ee7b7',
  '#047857',
  '#8fa398',
  '#34d399',
];

const SERIES_COLORS = {
  income: 'var(--accent)',
  expenses: 'var(--rf-muted, #8fa398)',
};

// ==================== 1. 6-MONTH CASH FLOW BAR CHART ====================
export function renderCashFlowChart(trend, currency) {
  if (!trend || !trend.length) {
    return '<div class="empty-state"><strong>No cash flow history yet</strong>Log salary or expense entries to build your 6-month trend.</div>';
  }

  const maxVal = Math.max(1, ...trend.flatMap((t) => [t.income || 0, t.expenses || 0]));
  const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const niceMax = Math.ceil(maxVal / mag) * mag;

  const width = 620;
  const height = 228;
  const padLeft = 52;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const groupW = plotW / trend.length;
  const barW = Math.min(18, (groupW - 28) / 2);
  const gap = 5;

  let gridSvg = '';
  for (let i = 0; i <= 4; i++) {
    const val = (niceMax / 4) * i;
    const y = padTop + plotH - (val / niceMax) * plotH;
    const label = val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `${Math.round(val)}`;
    gridSvg += `
      <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" style="stroke:var(--border);" stroke-width="1" stroke-dasharray="${i === 0 ? '' : '2 4'}" />
      <text x="${padLeft - 10}" y="${y + 3.5}" text-anchor="end" style="fill:var(--text-muted);font-family:var(--font-mono);" font-size="10">${label}</text>
    `;
  }

  let barsSvg = '';
  trend.forEach((t, idx) => {
    const cx = padLeft + idx * groupW + groupW / 2;
    const totalW = barW * 2 + gap;
    const startX = cx - totalW / 2;

    const series = [
      { val: t.income || 0, color: SERIES_COLORS.income, name: 'Net Salary', opacity: '0.92' },
      { val: t.expenses || 0, color: SERIES_COLORS.expenses, name: 'Expenses', opacity: '0.78' },
    ];

    series.forEach((s, si) => {
      const h = Math.max(0, (s.val / niceMax) * plotH);
      const x = startX + si * (barW + gap);
      const y = padTop + plotH - h;
      barsSvg += `
        <rect class="cf-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" style="fill:${s.color};" opacity="${s.opacity}">
          <title>${escapeHtml(t.label)} — ${s.name}: ${escapeHtml(formatMoney(s.val, currency))}</title>
        </rect>
      `;
    });

    barsSvg += `
      <text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" style="fill:var(--text-muted);font-family:var(--font-mono);" font-size="10.5" font-weight="500">${escapeHtml(t.label)}</text>
    `;
  });

  return `
    <div class="chart-legend chart-legend-top">
      <span class="legend-item"><span class="legend-dot" style="background:${SERIES_COLORS.income};"></span>Net Salary</span>
      <span class="legend-item"><span class="legend-dot" style="background:${SERIES_COLORS.expenses};"></span>Expenses</span>
    </div>
    <div style="width:100%;overflow-x:auto;">
      <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;min-width:380px;">
        ${gridSvg}
        ${barsSvg}
      </svg>
    </div>
  `;
}

// ==================== 2. RANKED CATEGORY BREAKDOWN BARS ====================
export function renderExpenseDonut(items, currency) {
  const sorted = [...(items || [])]
    .filter((x) => Number(x.amount) > 0)
    .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
  const total = sorted.reduce((s, x) => s + (Number(x.amount) || 0), 0);

  if (!sorted.length || total <= 0) {
    return '<div class="empty-state"><strong>No expenses logged</strong>Add expenses this month to see where your money goes.</div>';
  }

  const maxAmount = Number(sorted[0].amount) || 1;
  const topItems = sorted.slice(0, 6);

  const stackedSegments = sorted
    .map((item, idx) => {
      const pct = (Number(item.amount) / total) * 100;
      const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
      return `<span class="cat-seg" style="width:${pct.toFixed(2)}%;background:${color};" title="${escapeHtml(item.category)}: ${escapeHtml(formatMoney(item.amount, currency))} (${pct.toFixed(1)}%)"></span>`;
    })
    .join('');

  const rowsHtml = topItems
    .map((item, idx) => {
      const amt = Number(item.amount) || 0;
      const sharePct = (amt / total) * 100;
      const barPct = (amt / maxAmount) * 100;
      const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
      return `
        <div class="cat-row">
          <div class="cat-row-top">
            <span class="cat-name">
              <span class="cat-swatch" style="background:${color};"></span>
              <span>${escapeHtml(item.category)}</span>
            </span>
            <span class="cat-row-nums">
              <strong class="cat-row-amt">${escapeHtml(formatMoney(amt, currency))}</strong>
              <span class="cat-row-pct">${sharePct.toFixed(0)}%</span>
            </span>
          </div>
          <div class="cat-track">
            <div class="cat-fill" style="width:${barPct.toFixed(1)}%;background:${color};"></div>
          </div>
        </div>`;
    })
    .join('');

  return `
    <div class="cat-breakdown">
      <div class="cat-total-row">
        <span class="cat-total-label">Total Monthly Spend</span>
        <strong class="cat-total-val">${escapeHtml(formatMoney(total, currency))}</strong>
      </div>
      <div class="cat-stacked-bar" aria-hidden="true">${stackedSegments}</div>
      <div class="cat-rows">${rowsHtml}</div>
    </div>
  `;
}
