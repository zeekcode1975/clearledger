// ============================================================================
// ClearLedger — Excel (.xlsx) Export for Cloudflare Workers (Zero Node APIs)
// ============================================================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = textEncoder.encode(entry.name);
    const rawBuf = typeof entry.data === 'string' ? textEncoder.encode(entry.data) : entry.data;
    const crc = crc32(rawBuf);

    const localHeader = new Uint8Array(30);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, rawBuf.length, true);
    lv.setUint32(22, rawBuf.length, true);
    lv.setUint16(26, nameBuf.length, true);

    localParts.push(localHeader, nameBuf, rawBuf);

    const centralHeader = new Uint8Array(46);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, rawBuf.length, true);
    cv.setUint32(24, rawBuf.length, true);
    cv.setUint16(28, nameBuf.length, true);
    cv.setUint32(42, offset, true);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + rawBuf.length;
  }

  const centralDir = concatBytes(centralParts);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDir.length, true);
  ev.setUint32(16, offset, true);

  return concatBytes([...localParts, centralDir, eocd]);
}

// ============================================================================
// XML & WORKSHEET HELPERS
// ============================================================================
const PAYSLIP_MARK = '[[PAYSLIP]]';

function cleanNoteText(raw) {
  const s = String(raw || '');
  const idx = s.indexOf(PAYSLIP_MARK);
  return (idx === -1 ? s : s.slice(0, idx)).trim();
}

function xmlEscape(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(index) {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildWorksheetXml({ rows = [], colWidths = [] }) {
  const colsXml = colWidths.length
    ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = row
        .map((cell, cIdx) => {
          if (cell === null || cell === undefined) return '';
          const ref = `${colLetter(cIdx)}${rNum}`;
          const obj = typeof cell === 'object' && !Array.isArray(cell) ? cell : { v: cell };
          const styleAttr = obj.s !== undefined ? ` s="${obj.s}"` : '';

          if (obj.f) return `<c r="${ref}"${styleAttr}><f>${xmlEscape(obj.f)}</f></c>`;
          if (typeof obj.v === 'number' && Number.isFinite(obj.v)) return `<c r="${ref}"${styleAttr}><v>${obj.v}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${xmlEscape(obj.v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

// ============================================================================
// WORKBOOK GENERATOR (3 CLEAN SHEETS: SUMMARY, SALARY & PAY, MONTHLY EXPENSES)
// ============================================================================
export function generateFinancialWorkbook({ user, salaries = [], expenses = [] }) {
  const currencyLabel = user.currency || 'PHP';

  const salaryHeader = [
    'Pay Date', 'Period', 'Frequency', 'Employer', 'Basic Pay', 'Allowances',
    'Overtime', 'Bonuses', 'Other Income', 'Gross Pay', 'Tax', 'Statutory',
    'Loan Ded.', 'Other Ded.', 'Total Deductions', 'Net Pay', 'Notes',
  ].map((h) => ({ v: h, s: 1 }));

  const salaryRows = [salaryHeader];
  salaries.forEach((r, idx) => {
    const rn = idx + 2;
    salaryRows.push([
      r.pay_date, r.period_label, r.pay_frequency, r.employer,
      { v: Number(r.basic_pay) || 0, s: 2 },
      { v: Number(r.allowances) || 0, s: 2 },
      { v: Number(r.overtime_pay) || 0, s: 2 },
      { v: Number(r.bonuses) || 0, s: 2 },
      { v: Number(r.other_income) || 0, s: 2 },
      { f: `SUM(E${rn}:I${rn})`, s: 2 },
      { v: Number(r.tax_deduction) || 0, s: 2 },
      { v: Number(r.statutory_deduction) || 0, s: 2 },
      { v: Number(r.loan_deduction) || 0, s: 2 },
      { v: Number(r.other_deduction) || 0, s: 2 },
      { f: `SUM(K${rn}:N${rn})`, s: 2 },
      { f: `J${rn}-O${rn}`, s: 2 },
      cleanNoteText(r.notes),
    ]);
  });

  const salEnd = Math.max(2, salaries.length + 1);
  if (salaries.length > 0) {
    salaryRows.push([
      { v: 'TOTAL', s: 4 }, '', '', '',
      { f: `SUM(E2:E${salEnd})`, s: 4 },
      { f: `SUM(F2:F${salEnd})`, s: 4 },
      { f: `SUM(G2:G${salEnd})`, s: 4 },
      { f: `SUM(H2:H${salEnd})`, s: 4 },
      { f: `SUM(I2:I${salEnd})`, s: 4 },
      { f: `SUM(J2:J${salEnd})`, s: 4 },
      { f: `SUM(K2:K${salEnd})`, s: 4 },
      { f: `SUM(L2:L${salEnd})`, s: 4 },
      { f: `SUM(M2:M${salEnd})`, s: 4 },
      { f: `SUM(N2:N${salEnd})`, s: 4 },
      { f: `SUM(O2:O${salEnd})`, s: 4 },
      { f: `SUM(P2:P${salEnd})`, s: 4 },
      '',
    ]);
  }

  const expHeader = [
    'Date', 'Category', 'Description', 'Merchant', 'Payment Method', 'Recurring', `Amount (${currencyLabel})`, 'Notes',
  ].map((h) => ({ v: h, s: 1 }));

  const expRows = [expHeader];
  expenses.forEach((e) => {
    expRows.push([
      e.expense_date, e.category, e.description, e.merchant, e.payment_method,
      e.is_recurring ? 'Yes' : 'No',
      { v: Number(e.amount) || 0, s: 2 },
      e.notes || '',
    ]);
  });

  const expEnd = Math.max(2, expenses.length + 1);
  if (expenses.length > 0) {
    expRows.push([
      { v: 'TOTAL', s: 4 }, '', '', '', '', '',
      { f: `SUM(G2:G${expEnd})`, s: 4 }, '',
    ]);
  }

  const summaryRows = [
    [
      { v: `ClearLedger Financial Summary — ${user.full_name}`, s: 1 },
      { v: `Currency: ${currencyLabel}`, s: 1 },
      { v: `Generated: ${new Date().toISOString().slice(0, 10)}`, s: 1 },
    ],
    ['', '', ''],
    [{ v: 'Metric', s: 1 }, { v: `Amount (${currencyLabel})`, s: 1 }, { v: 'Description', s: 1 }],
    [{ v: 'Total Gross Salary', s: 3 }, salaries.length ? { f: `SUM('Salary & Pay'!J2:J${salEnd})`, s: 2 } : { v: 0, s: 2 }, 'Sum of all recorded gross pay'],
    [{ v: 'Total Payroll Deductions', s: 3 }, salaries.length ? { f: `SUM('Salary & Pay'!O2:O${salEnd})`, s: 2 } : { v: 0, s: 2 }, 'Tax, statutory, loan & other deductions'],
    [{ v: 'Total Net Take-Home Pay', s: 3 }, salaries.length ? { f: `SUM('Salary & Pay'!P2:P${salEnd})`, s: 2 } : { v: 0, s: 2 }, 'Net income received'],
    [{ v: 'Total Monthly Expenses', s: 3 }, expenses.length ? { f: `SUM('Monthly Expenses'!G2:G${expEnd})`, s: 2 } : { v: 0, s: 2 }, 'All recorded expenses'],
    [{ v: 'Net Cash Position (Net Pay - Expenses)', s: 4 }, { f: 'B6-B7', s: 4 }, { v: 'Live Excel calculation', s: 4 }],
  ];

  const sheets = [
    { name: 'Executive Summary', rows: summaryRows, colWidths: [40, 22, 36] },
    { name: 'Salary & Pay', rows: salaryRows, colWidths: [13, 22, 15, 24, 14, 14, 13, 13, 14, 15, 13, 13, 13, 13, 16, 15, 28] },
    { name: 'Monthly Expenses', rows: expRows, colWidths: [13, 22, 30, 22, 16, 11, 16, 28] },
  ];

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
  <fonts count="3">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF18181B"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F3F6"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="double"><color rgb="FF18181B"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const entries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: stylesXml },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(s),
    })),
  ];

  return buildZip(entries);
}
