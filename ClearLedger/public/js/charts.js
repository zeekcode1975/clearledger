import { formatMoney, escapeHtml } from './api.js';

// Chart colors read the live palette (CSS variables), so they follow Settings > Appearance
// instantly. Emerald (income) and crimson (expense) stay semantic in every palette.
const DONUT_COLORS = [
  'var(--primary)',
  'var(--indigo)', // accent color of the active palette
  'var(--emerald)',
  'var(--amber)',
  'var(--crimson)',
  'color-mix(in srgb, var(--primary) 55%, white)',
  'color-mix(in srgb, var(--indigo) 60%, black)',
  'var(--text-muted)',
];

const SERIES_COLORS = {
  income: 'var(--emerald)',
  expenses: 'var(--crimson)',
  contributions: 'var(--indigo)',
};

export function renderCashFlowChart(trend, currency) {
  if (!trend || !trend.length) {
    return '<div class="empty-state"><strong>No cash flow history yet</strong>Add salary and expense entries to visualize your 6-month trend.</div>';
  }

  const maxVal = Math.max(
    1,
    ...trend.flatMap((t) => [t.income || 0, t.expenses || 0, t.contributions || 0])
  );
  // Round ceiling to nice step
  const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const niceMax = Math.ceil(maxVal / mag) * mag;

  const width = 620;
  const height = 240;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const groupW = plotW / trend.length;
  const barW = Math.min(18, (groupW - 22) / 3);
  const gap = 4;

  let gridSvg = '';
  for (let i = 0; i <= 4; i++) {
    const val = (niceMax / 4) * i;
    const y = padTop + plotH - (val / niceMax) * plotH;
    const label = val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `${Math.round(val)}`;
    gridSvg += `
      <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" style="stroke:var(--border);" stroke-dasharray="${i === 0 ? '' : '3 3'}" />
      <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" style="fill:var(--text-muted);" font-size="10.5">${label}</text>
    `;
  }

  let barsSvg = '';
  trend.forEach((t, idx) => {
    const cx = padLeft + idx * groupW + groupW / 2;
    const totalW = barW * 3 + gap * 2;
    const startX = cx - totalW / 2;

    const series = [
      { val: t.income, color: SERIES_COLORS.income, name: 'Net Income' },
      { val: t.expenses, color: SERIES_COLORS.expenses, name: 'Expenses' },
      { val: t.contributions, color: SERIES_COLORS.contributions, name: 'Contributions' },
    ];

    series.forEach((s, si) => {
      const h = Math.max(0, (s.val / niceMax) * plotH);
      const x = startX + si * (barW + gap);
      const y = padTop + plotH - h;
      barsSvg += `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" style="fill:${s.color};" opacity="0.9">
          <title>${escapeHtml(t.label)} — ${s.name}: ${escapeHtml(formatMoney(s.val, currency))}</title>
        </rect>
      `;
    });

    barsSvg += `
      <text x="${cx.toFixed(1)}" y="${height - 10}" text-anchor="middle" style="fill:var(--text-secondary);" font-size="11" font-weight="600">${escapeHtml(t.label)}</text>
    `;
  });

  return `
    <div style="width:100%;overflow-x:auto;">
      <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;min-width:440px;">
        ${gridSvg}
        ${barsSvg}
      </svg>
    </div>
    <div class="chart-legend" style="margin-top:10px;justify-content:center;">
      <span class="legend-item"><span class="legend-dot" style="background:${SERIES_COLORS.income};"></span>Net Salary</span>
      <span class="legend-item"><span class="legend-dot" style="background:${SERIES_COLORS.expenses};"></span>Monthly Expenses</span>
      <span class="legend-item"><span class="legend-dot" style="background:${SERIES_COLORS.contributions};"></span>Contributions</span>
    </div>
  `;
}

export function renderExpenseDonut(items, currency) {
  const total = (items || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  if (!items || !items.length || total <= 0) {
    return '<div class="empty-state"><strong>No expenses this month</strong>Log an expense to view your category breakdown.</div>';
  }

  const size = 180;
  const cx = size / 2;
  const cy = size / 2;
  const r = 64;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const arcs = items.map((item, idx) => {
    const frac = item.amount / total;
    const len = frac * circumference;
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const arc = `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" style="stroke:${color};" stroke-width="24"
        stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})">
        <title>${escapeHtml(item.category)}: ${escapeHtml(formatMoney(item.amount, currency))} (${(frac * 100).toFixed(1)}%)</title>
      </circle>
    `;
    offset += len;
    return { arc, color, item, pct: (frac * 100).toFixed(1) };
  });

  return `
    <div class="donut-layout">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" style="stroke:var(--bg-muted);" stroke-width="24"/>
        ${arcs.map((a) => a.arc).join('')}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" style="fill:var(--text-muted);" font-size="10" font-weight="600">TOTAL SPEND</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" style="fill:var(--text-primary);" font-size="12.5" font-weight="800">${escapeHtml(formatMoney(total, currency))}</text>
      </svg>
      <div class="donut-legend-list">
        ${arcs
          .slice(0, 7)
          .map(
            (a) => `
          <div class="donut-legend-row">
            <span class="legend-item">
              <span class="legend-dot" style="background:${a.color};"></span>
              <span>${escapeHtml(a.item.category)}</span>
            </span>
            <span class="num" style="font-weight:600;">${escapeHtml(formatMoney(a.item.amount, currency))} <span class="text-muted" style="font-weight:400;">(${a.pct}%)</span></span>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}
