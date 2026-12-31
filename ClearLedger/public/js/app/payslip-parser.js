// ============================================================================
// PAYSLIP TEXT PARSER (pure logic, no DOM): turns scanned / pasted payslip text into Salary form values.
// Works on row-wise text ("Days 11   Reg. Hol. Pay -"), tab-separated spreadsheet copies and
// "label on one line, value on the next" lists.
// ============================================================================

const FIELD_ALIASES = {
  earnings: {
    days: ['days', 'days worked', 'no of days', 'number of days', 'work days'],
    basicPay: ['basic pay', 'basic salary'],
    ndPayPrem: ['nd pay premium', 'nd pay prem', 'night differential', 'nd pay'],
    riceAllowance: ['rice allowance', 'rice subsidy'],
    dailyMeal: ['daily meal for graveyard shift', 'daily meal', 'meal allowance'],
    uniform: ['uniform allowance', 'uniform'],
    laundry: ['laundry allowance', 'laundry'],
    otPay: ['o t pay', 'ot pay', 'overtime pay', 'overtime'],
    regHolPay: ['reg hol pay prem', 'reg hol pay premium', 'reg hol pay', 'regular holiday pay premium', 'regular holiday pay prem', 'regular holiday pay', 'regular holiday'],
    spHolPay: ['sp hol pay prem', 'sp hol pay premium', 'sp hol pay', 'special holiday pay premium', 'special holiday pay prem', 'special holiday pay', 'special holiday', 'sp holiday'],
    leaveWithPay: ['leave with pay', 'paid leave', 'service incentive leave'],
    adjustment: ['adjustments', 'adjustment'],
  },
  deductions: {
    absences: ['absences', 'absent'],
    lateUtOb: ['late ut ob', 'late undertime', 'tardiness'],
    sssContribution: ['sss contribution', 'sss premium'],
    philhealth: ['philhealth contribution', 'phil health', 'philhealth'],
    hmdf: ['hmdf contribution', 'hdmf contribution', 'pag ibig contribution', 'pag ibig premium', 'pag ibig', 'hmdf', 'hdmf'],
    amps: ['amps'],
    sssLoan: ['sss loan'],
    sssCalamity: ['sss calamity loan', 'sss calamity'],
    hmdfLoan: ['hmdf loan', 'hdmf loan', 'pag ibig loan'],
    pagibigCalamity: ['pag ibig calamity loan', 'pag ibig calamity', 'pagibig calamity', 'hmdf calamity', 'hdmf calamity'],
    ca: ['cash advance', 'ca'],
    withholdingTax: ['withholding tax', 'wtax', 'tax'],
    statutory: ['statutory'],
  },
  bonuses: {
    attendanceBonus: [
      'attendance bonus', 'att bonus', 'att. bonus', 'att bonus pay',
      'attendance bon', 'attend bonus', 'attendance incentive',
      'perfect attendance bonus', 'perfect attendance', 'attendance'
    ],
    tenureBonus: ['tenure bonus'],
    oic: ['oic'],
    internalInc: ['internal incentive', 'internal inc'],
    external: ['external incentive', 'external inc', 'external'],
  },
};

const TOTAL_ALIASES = {
  totalEarnings: ['total of pay', 'total earnings', 'total income', 'gross pay', 'gross earnings'],
  totalDeduction: ['total deductions', 'total deduction'],
  totalBonus: ['total bonuses', 'total bonus'],
  netPay: ['net salary', 'take home pay', 'net pay'],
  finalPay: ['final pay', 'grand total'],
};

const META_ALIASES = {
  name: ['last name', 'employee name', 'name'],
  cluster: ['cluster'],
  campaign: ['campaign'],
  employer: ['employer', 'company name', 'company'],
  cutoff: ['payroll cut off', 'payroll cutoff', 'payroll period', 'pay period', 'period covered', 'cut off', 'cutoff'],
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aliasRegex = (alias) => new RegExp(alias.split(' ').map(escapeRe).join('[\\W_]*'), 'gi');

const CATALOG = [];
Object.entries(FIELD_ALIASES).forEach(([group, fields]) => {
  Object.entries(fields).forEach(([key, aliases]) => aliases.forEach((a) => CATALOG.push({ kind: 'field', group, key, re: aliasRegex(a) })));
});
Object.entries(TOTAL_ALIASES).forEach(([key, aliases]) => aliases.forEach((a) => CATALOG.push({ kind: 'total', key, re: aliasRegex(a) })));
Object.entries(META_ALIASES).forEach(([key, aliases]) => aliases.forEach((a) => CATALOG.push({ kind: 'meta', key, re: aliasRegex(a) })));

const LEVELS = ['high', 'check', 'low'];
export const downgrade = (level, steps = 1) => LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(level) + steps)];
export const round4 = (n) => Math.round(n * 10000) / 10000;
const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// Amount tokens
// ---------------------------------------------------------------------------
const DIGIT_FIXES = { O: '0', o: '0', Q: '0', D: '0', l: '1', I: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2' };

// -> { kind: 'dash' } | { kind: 'number', value, repaired } | null
export function parseAmountToken(rawToken) {
  let t = String(rawToken || '').trim().replace(/[|¦]+$/g, '').replace(/[;:]+$/g, '');
  if (!t) return null;
  if (/^(?:n\/a|nil|none)$/i.test(t) || /^[-–—_~=]{1,3}$/.test(t)) return { kind: 'dash', value: 0 };
  t = t.replace(/^(?:php|₱|\$)\s*/i, '').replace(/^p(?=\d)/i, '');
  let negative = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1); }
  if (/^[-–—−]/.test(t)) { negative = !negative ? true : negative; t = t.slice(1); }
  if (/^\+/.test(t)) t = t.slice(1);
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
  let repaired = false;
  if (/[A-Za-z|!]/.test(t)) {
    const fixed = t.replace(/[A-Za-z|!]/g, (c) => (DIGIT_FIXES[c] !== undefined ? DIGIT_FIXES[c] : '#'));
    const letters = (t.match(/[A-Za-z|!]/g) || []).length;
    if (!fixed.includes('#') && letters <= 2 && /\d/.test(t)) { t = fixed; repaired = true; } else return null;
  }
  const cleaned = t.replace(/,/g, '');
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return { kind: 'number', value: negative ? -value : value, repaired };
}

// First token after a label: a number, a dash ("blank"), or nothing recognisable.
function readValue(segment) {
  let s = String(segment || '').replace(/^[\s:=]+/, '');
  if (!s) return { kind: 'none' };
  const token = s.split(/\s+/)[0];
  const parsed = parseAmountToken(token);
  if (parsed) return { ...parsed, raw: token };
  if (/^(?:php|₱|\$)$/i.test(token)) return readValue(s.slice(token.length)); // "PHP 1,000"
  return { kind: 'none' };
}

function readTextValue(segment) {
  const s = String(segment || '').replace(/^[\s:=]+/, '').replace(/\s+/g, ' ').trim();
  if (!s || /^[-–—_]+$/.test(s)) return null;
  return s;
}

// ---------------------------------------------------------------------------
// Pay period ("Nov 1-15, 2026", "November 16 - 30", "11/01/2026 - 11/15/2026", "2026-11-01 to 2026-11-15")
// ---------------------------------------------------------------------------
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (word) => {
  const w = String(word || '').toLowerCase();
  if (w.length < 3) return -1;
  const idx = MONTH_NAMES.indexOf(w.slice(0, 3));
  const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][idx];
  return idx >= 0 && (full === w || full.startsWith(w) || w.length === 3 || (w === 'sept')) ? idx : -1;
};

export function parseCutoff(text, referenceDate = new Date()) {
  const t = String(text || '').replace(/[–—−]/g, '-').trim();
  if (!t) return null;
  const refYear = referenceDate.getFullYear();
  const pad = (n) => String(n).padStart(2, '0');
  let y; let mStart; let mEnd; let dStart; let dEnd;

  let m = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to|until)\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?/i.exec(t);
  if (m && monthIndex(m[1]) >= 0) {
    mStart = monthIndex(m[1]);
    mEnd = m[3] ? monthIndex(m[3]) : mStart;
    dStart = Number(m[2]);
    dEnd = Number(m[4]);
    y = m[5] ? Number(m[5]) : refYear;
  } else {
    m = /(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})\s*(?:-|to)\s*(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})/i.exec(t);
    if (!m) return null;
    const ymd = String(m[1]).length === 4;
    y = Number(ymd ? m[1] : m[3]);
    mStart = Number(ymd ? m[2] : m[1]) - 1;
    dStart = Number(ymd ? m[3] : m[2]);
    mEnd = Number(String(m[4]).length === 4 ? m[5] : m[4]) - 1;
    dEnd = Number(String(m[4]).length === 4 ? m[6] : m[5]);
  }
  if (![mStart, mEnd, dStart, dEnd, y].every(Number.isFinite) || mStart < 0 || mEnd < 0 || mStart !== mEnd) return null;
  if (dStart < 1 || dEnd < dStart || dEnd > 31) return null;
  const period = dStart <= 15 ? 'first' : 'second';
  return { month: `${y}-${pad(mStart + 1)}`, period, label: t };
}

// ---------------------------------------------------------------------------
// Text -> labelled values
// ---------------------------------------------------------------------------
function findLineMatches(line) {
  const found = [];
  CATALOG.forEach((entry) => {
    entry.re.lastIndex = 0;
    let m = entry.re.exec(line);
    while (m) {
      if (m[0].length === 0) { entry.re.lastIndex += 1; m = entry.re.exec(line); continue; }
      const start = m.index;
      const end = start + m[0].length;
      const before = line[start - 1];
      const after = line[end];
      const clean = !(before && /[A-Za-z0-9]/.test(before)) && !(after && /[A-Za-z0-9]/.test(after));
      // TOTAL OT PAY is a printed subtotal, not the individual O.T. Pay field.
      const isOvertimeSubtotal = entry.kind === 'field' && entry.group === 'earnings' && entry.key === 'otPay'
        && /\btotal[\W_]*o[\W_]*t[\W_]*pay\b/i.test(line);
      if (clean && !isOvertimeSubtotal) found.push({ entry, start, end, len: m[0].replace(/[\W_]/g, '').length });
      m = entry.re.exec(line);
    }
  });
  // The longest label wins where labels overlap ("total deduction" beats "total", "sss calamity" beats "sss").
  found.sort((a, b) => b.len - a.len || a.start - b.start);
  const kept = [];
  found.forEach((c) => {
    if (!kept.some((k) => c.start < k.end && c.end > k.start)) kept.push(c);
  });
  return kept.sort((a, b) => a.start - b.start);
}

// Remove OCR noise from borders, table boxes, and stray punctuation before
// matching labels or reading amounts. Keep punctuation that can be meaningful
// in payslips: decimal points, thousands commas, date slashes, minus signs,
// parentheses, currency symbols, and apostrophes inside names.
export function cleanPayslipOcrText(rawText) {
  return String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\t/g, '   ')
    .split('\n')
    .map((line) => line
      .replace(/[\[\]{};\\]/g, ' ')
      .replace(/(?<![A-Za-z0-9])'(?![A-Za-z0-9])|(?<![A-Za-z0-9])'|'(?![A-Za-z0-9])/g, ' ')
      .replace(/[|¦]/g, ' ')
      .replace(/[ \f\v]+/g, ' ')
      .trim())
    // Drop rows made only of OCR punctuation / table-border fragments.
    .filter((line) => /[A-Za-z0-9₱$]/.test(line))
    .join('\n');
}

export function parsePayslipText(rawText, { ocrConfidence = null, referenceDate = new Date() } = {}) {
  const text = cleanPayslipOcrText(rawText);
  const lines = text.split('\n');

  const hits = {}; // "field:group.key" | "total:key" | "meta:key" -> [{ value info }]
  const push = (id, info) => { (hits[id] = hits[id] || []).push(info); };

  lines.forEach((line, li) => {
    const matches = findLineMatches(line);
    matches.forEach((m, i) => {
      const segEnd = i + 1 < matches.length ? matches[i + 1].start : line.length;
      const segment = line.slice(m.end, segEnd);
      const { entry } = m;
      const id = entry.kind === 'field' ? `field:${entry.group}.${entry.key}` : `${entry.kind}:${entry.key}`;
      if (entry.kind === 'meta') {
        push(id, { text: readTextValue(segment) });
        return;
      }
      let info = readValue(segment);
      // "Label" alone on a line with its amount on the next line
      if (info.kind === 'none' && i === matches.length - 1 && !segment.trim()) {
        for (let k = li + 1; k < lines.length && k <= li + 2; k += 1) {
          const next = lines[k].trim();
          if (!next) continue;
          const single = readValue(next);
          if (single.kind !== 'none' && next.split(/\s+/).length === 1) info = single;
          break;
        }
      }
      push(id, info);
    });
  });

  const lowOcr = ocrConfidence !== null && ocrConfidence < 65;
  const veryLowOcr = ocrConfidence !== null && ocrConfidence < 40;

  const pick = (list) => {
    if (!list || !list.length) return { kind: 'none' };
    const numbers = list.filter((x) => x.kind === 'number');
    if (numbers.length) {
      const first = numbers[0];
      const conflict = numbers.some((x) => Math.abs(x.value - first.value) > 0.005);
      let confidence = first.repaired ? 'check' : 'high';
      if (conflict) confidence = 'low';
      if (veryLowOcr) confidence = 'low'; else if (lowOcr) confidence = downgrade(confidence);
      return { kind: 'number', value: first.value, repaired: Boolean(first.repaired), conflict, confidence, raw: first.raw };
    }
    if (list.some((x) => x.kind === 'dash')) return { kind: 'dash', value: 0 };
    return { kind: 'none' };
  };

  const fields = { earnings: {}, deductions: {}, bonuses: {} };
  let matched = 0;
  Object.entries(FIELD_ALIASES).forEach(([group, defs]) => {
    Object.keys(defs).forEach((key) => {
      const r = pick(hits[`field:${group}.${key}`]);
      if (r.kind !== 'none') { fields[group][key] = r; matched += 1; }
    });
  });
  const printed = {};
  Object.keys(TOTAL_ALIASES).forEach((key) => {
    const r = pick(hits[`total:${key}`]);
    if (r.kind !== 'none') { printed[key] = r; matched += 1; }
  });

  const metaText = (key) => (hits[`meta:${key}`] || []).map((x) => x.text).find(Boolean) || null;
  const cutoffText = metaText('cutoff');
  const meta = {
    name: metaText('name'),
    cluster: metaText('cluster'),
    campaign: metaText('campaign'),
    employer: metaText('employer') || metaText('campaign'),
    employerFrom: metaText('employer') ? 'employer' : (metaText('campaign') ? 'campaign' : null),
    cutoffText,
    cutoff: parseCutoff(cutoffText, referenceDate),
  };

  return { fields, printed, meta, matched, ocrConfidence, lowOcr };
}

// ---------------------------------------------------------------------------
// Parsed values -> review rows for the Salary form
// ---------------------------------------------------------------------------
const GROUPS = ['earnings', 'deductions', 'bonuses'];
const TOL = 0.05;

export const fmtAmount = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

function evaluateTotals(parsed, defs, mode, days) {
  const sumGroup = (group) => defs[group].reduce((s, f) => {
    if (f.count) return s;
    const h = parsed.fields[group][f.key];
    if (!h || h.kind !== 'number') return s;
    return s + (mode === 'rates' && f.multiply && days > 0 ? h.value * days : h.value);
  }, 0);
  const e = sumGroup('earnings');
  const d = sumGroup('deductions');
  const b = sumGroup('bonuses');
  const checks = [];
  const add = (label, printedHit, computed) => {
    if (printedHit && printedHit.kind !== 'none') checks.push({ label, printed: printedHit.value, computed: round2(computed), ok: Math.abs(printedHit.value - computed) <= TOL });
  };
  add('Total earnings', parsed.printed.totalEarnings, e);
  add('Total deduction', parsed.printed.totalDeduction, d);
  add('Total bonus', parsed.printed.totalBonus, b);
  add('Net pay', parsed.printed.netPay, e - d);
  add('Final pay', parsed.printed.finalPay, e - d + b);
  return checks;
}

export function buildImportPlan(parsed, current, defs) {
  const cur = { earnings: {}, deductions: {}, bonuses: {}, ...(current || {}) };
  GROUPS.forEach((g) => { cur[g] = cur[g] || {}; });

  const importedDays = parsed.fields.earnings.days?.kind === 'number' ? parsed.fields.earnings.days.value : 0;
  const days = importedDays > 0 ? importedDays : (Number(cur.earnings.days) || 0);

  // Payslips print totals (Basic Pay for 11 days = 6,875.00) but the form takes a per-day rate for some lines.
  // Decide which reading makes the printed totals add up.
  let mode = 'totals';
  let checks = evaluateTotals(parsed, defs, 'totals', days);
  let verified = checks.length ? checks.every((c) => c.ok) : null;
  if (verified === false && days > 0) {
    const alt = evaluateTotals(parsed, defs, 'rates', days);
    if (alt.length && alt.every((c) => c.ok)) { mode = 'rates'; checks = alt; verified = true; }
  }

  const rows = [];
  let blankCount = 0;
  let sameCount = 0;
  const warnings = [];

  // --- pay period & employer ---
  const cutoff = parsed.meta.cutoff;
  if (cutoff) {
    if (cutoff.month !== cur.month) {
      rows.push({ id: 'meta.month', type: 'month', label: 'Month', value: cutoff.month, current: cur.month || '', status: cur.month ? 'conflict' : 'new', confidence: 'check', note: `From the cut-off "${cutoff.label}"`, checked: !cur.month });
    } else sameCount += 1;
    if (cutoff.period !== cur.period) {
      rows.push({ id: 'meta.period', type: 'period', label: 'Date period', value: cutoff.period, current: cur.period || '', status: cur.period ? 'conflict' : 'new', confidence: 'check', note: `From the cut-off "${cutoff.label}"`, checked: !cur.period });
    } else sameCount += 1;
  } else if (parsed.meta.cutoffText) {
    warnings.push(`Couldn't read the pay period from "${parsed.meta.cutoffText}". Pick the month and period yourself.`);
  }
  if (parsed.meta.employer) {
    const same = String(cur.employer || '').trim().toLowerCase() === parsed.meta.employer.toLowerCase();
    if (same) sameCount += 1;
    else rows.push({ id: 'meta.employer', type: 'text', label: 'Employer / Source', value: parsed.meta.employer, current: cur.employer || '', status: cur.employer ? 'conflict' : 'new', confidence: 'check', note: parsed.meta.employerFrom === 'campaign' ? 'Taken from "Campaign" on the payslip' : '', checked: !cur.employer });
  }

  // --- amounts ---
  GROUPS.forEach((group) => {
    defs[group].forEach((f) => {
      const hit = parsed.fields[group][f.key];
      if (!hit) return;
      const curRaw = cur[group][f.key];
      const curNum = Number(curRaw) || 0;
      const id = `${group}.${f.key}`;
      if (hit.kind === 'dash') {
        if (curNum !== 0) rows.push({ id, group, key: f.key, type: 'number', label: f.label, value: '', current: String(curRaw), status: 'blank-conflict', confidence: 'check', note: 'The payslip shows "-" (blank), but your form has a value. Left as is unless you tick this.', checked: false });
        else blankCount += 1;
        return;
      }
      let value = hit.value;
      let confidence = hit.confidence;
      let note = '';
      if (f.multiply && !f.count) {
        if (mode === 'totals' && days > 0) {
          value = round4(hit.value / days);
          note = `${fmtAmount(hit.value)} total ÷ ${days} days = ${fmtAmount(value)} per day`;
          if (Math.abs(value * days - hit.value) > 0.005) { confidence = downgrade(confidence); note += ' (rounded)'; }
        } else if (mode === 'totals') {
          confidence = downgrade(confidence);
          note = 'Days not found, so this is entered as a total';
        } else note = 'Per-day rate, as printed';
      }
      if (verified === true && confidence === 'check' && hit.repaired) confidence = 'high'; // totals add up, so the repaired digits are right
      const differs = Math.abs(value - curNum) > 0.00005;
      if (curNum !== 0 && !differs) { sameCount += 1; return; }
      const status = curNum === 0 ? 'new' : 'conflict';
      const checked = confidence !== 'low' && (status === 'new' || (f.key === 'days' && confidence === 'high'));
      rows.push({ id, group, key: f.key, type: 'number', label: f.label, value, current: curRaw === undefined ? '' : String(curRaw), status, confidence, note, checked });
    });
  });

  if (verified === false) {
    const bad = checks.filter((c) => !c.ok).map((c) => `${c.label}: payslip ${fmtAmount(c.printed)}, adds up to ${fmtAmount(c.computed)}`);
    warnings.push(`The amounts don't add up to the payslip totals (${bad.join('; ')}). A line may be missing or misread, so check the values.`);
  }
  if (importedDays > 0 && Number(cur.earnings.days) > 0 && importedDays !== Number(cur.earnings.days)) {
    warnings.push(`The payslip says ${importedDays} days but the attendance grid has ${cur.earnings.days}.`);
  }

  return { rows, blankCount, sameCount, warnings, verified, mode, checks, matched: parsed.matched, meta: parsed.meta };
}

// selection: { [rowId]: { checked: boolean, value: string } }  ->  merged draft + highlight marks
export function mergeImportSelection(plan, selection, current) {
  const merged = JSON.parse(JSON.stringify(current || {}));
  GROUPS.forEach((g) => { merged[g] = merged[g] || {}; });
  const marks = { earnings: {}, deductions: {}, bonuses: {}, meta: {} };
  let appliedCount = 0;
  let periodChanged = false;

  plan.rows.forEach((row) => {
    const sel = selection[row.id];
    if (!sel || !sel.checked) return;
    appliedCount += 1;
    const level = row.status === 'blank-conflict' ? 'check' : row.confidence;
    if (row.group) {
      const v = String(sel.value ?? '').trim();
      if (v === '' || Number(v) === 0) delete merged[row.group][row.key];
      else merged[row.group][row.key] = v;
      marks[row.group][row.key] = level;
    } else if (row.id === 'meta.month') {
      if (sel.value && sel.value !== merged.month) { merged.month = sel.value; periodChanged = true; }
      marks.meta.month = level;
    } else if (row.id === 'meta.period') {
      if (sel.value && sel.value !== merged.period) { merged.period = sel.value; periodChanged = true; }
      marks.meta.period = level;
    } else if (row.id === 'meta.employer') {
      merged.employer = String(sel.value || '').trim();
      marks.meta.employer = level;
    }
  });
  if (periodChanged) { // a different cut-off means the old absent / weekend-duty ticks no longer apply
    merged.absent = [];
    merged.weekendDuty = [];
    merged.pay_date = '';
  }

  const messages = [];
  if (plan.verified === true) messages.push('The amounts add up to the totals printed on the payslip.');
  plan.warnings.forEach((w) => messages.push(w));
  const summary = { tone: plan.verified === false || plan.warnings.length ? 'warn' : 'ok', messages };
  return { merged, marks, summary, appliedCount };
}
