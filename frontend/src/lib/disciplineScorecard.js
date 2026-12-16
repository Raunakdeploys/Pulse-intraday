function fmtInrSigned(val) {
  const n = Number(val || 0);
  const abs = Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '-' : n > 0 ? '+' : ''}₹${abs}`;
}

function fmtInrAbs(val) {
  const n = Math.abs(Number(val || 0));
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function buildScorecardShareText(autopsy) {
  if (!autopsy) return '';
  const leakLine = autopsy.topLeak
    ? `Top leak: ${autopsy.topLeak.title} (-${fmtInrAbs(autopsy.topLeak.leakInr)})`
    : 'Zero behavioral leaks flagged';
  return [
    `Pulse Intraday Flight Recorder (${autopsy.settledTrades} settled trades)`,
    `Discipline Score: ${autopsy.disciplineScore}/100 | Win Rate: ${autopsy.winRatePct}%`,
    `Gross P&L: ${fmtInrSigned(autopsy.grossPnlInr)} | NSE Charges & STT: -${fmtInrAbs(autopsy.totalChargesInr)} | Net: ${fmtInrSigned(autopsy.netAfterChargesInr)}`,
    `ICAI Speculative Turnover: ${fmtInrAbs(autopsy.speculativeTurnoverInr || 0)}`,
    leakLine,
  ].join('\n');
}

export async function downloadDisciplineScorecardPng(autopsy, traderName = 'NSE Trader') {
  if (!autopsy || typeof document === 'undefined') {
    throw new Error('Autopsy metrics are not loaded yet.');
  }

  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Background
  ctx.fillStyle = '#f5f5f7';
  ctx.fillRect(0, 0, width, height);

  // Main white editorial card
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 40, 36, width - 80, height - 72, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header brand + metadata
  ctx.fillStyle = '#1d1d1f';
  ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('pulse intraday', 80, 96);

  ctx.fillStyle = '#6e6e73';
  ctx.font = '500 18px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    `Verified Behavioral Flight Recorder · ${traderName} · ${new Date().toLocaleDateString('en-IN')}`,
    80,
    128
  );

  // Top-right Discipline Score block
  ctx.fillStyle = '#f5f5f7';
  roundRect(ctx, width - 310, 68, 230, 88, 16);
  ctx.fill();
  ctx.fillStyle = '#6e6e73';
  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DISCIPLINE SCORE', width - 284, 96);
  ctx.fillStyle = autopsy.disciplineScore >= 80 ? '#00b386' : autopsy.disciplineScore >= 60 ? '#d97706' : '#dc2626';
  ctx.font = '700 36px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${autopsy.disciplineScore}/100`, width - 284, 138);

  // Hairline divider
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(80, 174);
  ctx.lineTo(width - 80, 174);
  ctx.stroke();

  // 4 Primary Real Metrics Grid
  const boxes = [
    {
      label: 'GROSS P&L',
      val: fmtInrSigned(autopsy.grossPnlInr),
      sub: `${autopsy.settledTrades} closed · ${autopsy.winRatePct}% win rate`,
      color: Number(autopsy.grossPnlInr || 0) >= 0 ? '#00b386' : '#dc2626',
    },
    {
      label: 'INDIAN CHARGES & STT',
      val: `-${fmtInrAbs(autopsy.totalChargesInr)}`,
      sub: `Brokerage ${autopsy.brokerageSharePct || 0}% · Govt Taxes ${fmtInrAbs(autopsy.govTaxesInr || 0)}`,
      color: '#d97706',
    },
    {
      label: 'NET TAKE-HOME P&L',
      val: fmtInrSigned(autopsy.netAfterChargesInr),
      sub: `ICAI Turnover: ${fmtInrAbs(autopsy.speculativeTurnoverInr || 0)}`,
      color: Number(autopsy.netAfterChargesInr || 0) >= 0 ? '#00b386' : '#dc2626',
    },
    {
      label: 'LEAKED TO BAD HABITS',
      val: Number(autopsy.totalLeakInr || 0) > 0 ? `-${fmtInrAbs(autopsy.totalLeakInr)}` : '₹0.00',
      sub: `${autopsy.leaks?.length || 0} mistake pattern(s) detected`,
      color: Number(autopsy.totalLeakInr || 0) > 0 ? '#dc2626' : '#00b386',
    },
  ];

  const colW = 248;
  boxes.forEach((box, idx) => {
    const bx = 80 + idx * (colW + 16);
    const by = 204;
    ctx.fillStyle = '#f8f9fa';
    roundRect(ctx, bx, by, colW, 146, 16);
    ctx.fill();

    ctx.fillStyle = '#6e6e73';
    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(box.label, bx + 20, by + 34);

    ctx.fillStyle = box.color;
    ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(box.val, bx + 20, by + 82);

    ctx.fillStyle = '#424245';
    ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(box.sub, bx + 20, by + 118);
  });

  // Top Leak / Prescription Callout
  ctx.fillStyle = '#fafafa';
  roundRect(ctx, 80, 380, width - 160, 128, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.stroke();

  ctx.fillStyle = '#1d1d1f';
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  if (autopsy.topLeak) {
    ctx.fillText(
      `Primary Behavioral Leak: ${autopsy.topLeak.title} (-${fmtInrAbs(autopsy.topLeak.leakInr)})`,
      104,
      422
    );
    ctx.fillStyle = '#424245';
    ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(String(autopsy.topLeak.prescription || '').slice(0, 105), 104, 460);
  } else {
    ctx.fillText('Zero Behavioral Leaks Flagged Across Settled Trades', 104, 424);
    ctx.fillStyle = '#424245';
    ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      'Consistent stop-loss adherence and intraday pacing preserved net capital after charges.',
      104,
      462
    );
  }

  // Compliance footer
  ctx.fillStyle = '#86868b';
  ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    'Generated directly from tradebook ledger · Educational risk analytics only (Not SEBI-registered investment advice)',
    80,
    556
  );

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode PNG scorecard.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pulse-discipline-scorecard-${new Date().toISOString().slice(0, 10)}.png`;
  a.click();
  URL.revokeObjectURL(url);
}
