import { useEffect, useState } from 'react';
import { FileSpreadsheet, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Drawer, Modal } from '@/components/ui/modal';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { cn, formatInr, formatSignedPct } from '@/lib/utils';

const SETUPS = ['ORB Breakout', 'VWAP Pullback', 'Gap & Go', 'Mean Reversion', 'Range Reclaim', 'Momentum Scalp'];

export function TradeInspectorDrawer({ trade, open, onClose, onSave, onDelete, onRunAiReview }) {
  const [status, setStatus] = useState('OPEN');
  const [exitPrice, setExitPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!trade) return;
    setStatus(trade.status || 'OPEN');
    setExitPrice(trade.exit_price !== null && trade.exit_price !== undefined ? String(trade.exit_price) : '');
    setNotes(trade.notes || '');
  }, [trade]);

  if (!trade) return null;

  const isProfit = Number(trade.pnl || 0) >= 0;
  const riskPerShare = Math.abs(Number(trade.entry_price) - Number(trade.stop_loss));
  const rewardPerShare = trade.target_price ? Math.abs(Number(trade.target_price) - Number(trade.entry_price)) : null;
  const plannedRR = riskPerShare > 0 && rewardPerShare !== null ? (rewardPerShare / riskPerShare).toFixed(2) : '—';

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(trade.id, {
        status,
        exit_price: exitPrice.trim() === '' ? null : Number(exitPrice),
        notes,
      });
      toast.success(`${trade.symbol} trade updated.`);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDelete(trade.id);
      toast.success(`${trade.symbol} removed from journal.`);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`${trade.symbol} · ${trade.side}`}
      subtitle={`${trade.company_name || trade.symbol} · ${trade.session_date} · ${trade.setup}`}
    >
      <div className="space-y-6">
        {/* Highlight PnL Strip */}
        <div className="rounded-2xl bg-[#f5f5f7] p-5 flex items-center justify-between gap-4 tabular-nums">
          <div>
            <p className="text-xs text-[#6e6e73]">Realized / Tracked P&L</p>
            <p
              className={cn(
                'text-2xl font-semibold tracking-[-0.03em] mt-0.5',
                isProfit ? 'text-[#16a34a]' : 'text-[#dc2626]'
              )}
            >
              {trade.pnl >= 0 ? '+' : ''}
              {formatInr(trade.pnl)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-[#6e6e73]">Return / Planned R:R</p>
            <p className="text-sm font-semibold text-[#1d1d1f] mt-0.5">
              {formatSignedPct(trade.pnl_pct)} · {plannedRR}R
            </p>
          </div>
        </div>

        {/* Key Price Levels */}
        <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
          <div className="rounded-2xl border border-black/[0.06] p-3.5">
            <span className="text-[#86868b] block">Entry Price</span>
            <span className="text-sm font-semibold text-[#1d1d1f] mt-0.5 block">{formatInr(trade.entry_price)}</span>
          </div>
          <div className="rounded-2xl border border-black/[0.06] p-3.5">
            <span className="text-[#86868b] block">Stop Loss</span>
            <span className="text-sm font-semibold text-[#dc2626] mt-0.5 block">{formatInr(trade.stop_loss)}</span>
          </div>
          <div className="rounded-2xl border border-black/[0.06] p-3.5">
            <span className="text-[#86868b] block">Target Price</span>
            <span className="text-sm font-semibold text-[#16a34a] mt-0.5 block">
              {trade.target_price ? formatInr(trade.target_price) : 'Open target'}
            </span>
          </div>
          <div className="rounded-2xl border border-black/[0.06] p-3.5">
            <span className="text-[#86868b] block">Position Size</span>
            <span className="text-sm font-semibold text-[#1d1d1f] mt-0.5 block">{trade.quantity} qty</span>
          </div>
        </div>

        {/* Editable Outcome Form */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Trade status</label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
                <option value="OPEN">OPEN</option>
                <option value="CLOSED">CLOSED</option>
                <option value="REVIEW">REVIEW</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Exit price (₹)</label>
              <Input
                type="number"
                step="0.05"
                placeholder="Optional if open"
                className="tabular-nums"
                value={exitPrice}
                onChange={(e) => setExitPrice(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Execution & discipline notes</label>
            <textarea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document entry trigger, liquidity reaction, or emotional discipline..."
              className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onClose();
                onRunAiReview?.(trade);
              }}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0071e3]" />
              Audit with Gemini
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={handleDelete}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                Save changes
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Drawer>
  );
}

export function LogTradeModal({ open, onClose, onCreate }) {
  const [symbol, setSymbol] = useState('RELIANCE');
  const [side, setSide] = useState('LONG');
  const [setup, setSetup] = useState('ORB Breakout');
  const [quantity, setQuantity] = useState('50');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [exitPrice, setExitPrice] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onCreate({
        symbol: symbol.trim().toUpperCase(),
        side,
        setup,
        quantity: Number(quantity),
        entry_price: Number(entryPrice),
        stop_loss: Number(stopLoss),
        target_price: targetPrice ? Number(targetPrice) : null,
        exit_price: exitPrice ? Number(exitPrice) : null,
        status: exitPrice ? 'CLOSED' : status,
        notes,
      });
      toast.success(`Logged ${symbol.trim().toUpperCase()} setup.`);
      setEntryPrice('');
      setStopLoss('');
      setTargetPrice('');
      setExitPrice('');
      setNotes('');
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log intraday trade"
      subtitle="Anchor symbol, risk stop, and setup thesis directly into your ledger."
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol</label>
            <SymbolSearchInput
              required
              placeholder="RELIANCE, INFY, TRENT…"
              value={symbol}
              onChange={setSymbol}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Direction</label>
            <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-full">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Setup Playbook</label>
            <Select value={setup} onChange={(e) => setSetup(e.target.value)} className="w-full">
              {SETUPS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Quantity</label>
            <Input
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Entry (₹)</label>
            <Input
              type="number"
              step="0.05"
              required
              placeholder="1315.00"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Stop Loss (₹)</label>
            <Input
              type="number"
              step="0.05"
              required
              placeholder="1304.00"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target (₹)</label>
            <Input
              type="number"
              step="0.05"
              placeholder="1335.00"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Exit Price (if closed)</label>
            <Input
              type="number"
              step="0.05"
              placeholder="Leave blank if still OPEN"
              value={exitPrice}
              onChange={(e) => setExitPrice(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Initial Status</label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
              <option value="OPEN">OPEN</option>
              <option value="CLOSED">CLOSED</option>
              <option value="REVIEW">REVIEW</option>
            </Select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Trade Thesis & Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Opening range reclaim above VWAP with NIFTY 50 breadth positive..."
            className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Saving…' : 'Save trade entry'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ImportReviewModal({ open, onClose, onCreateBatch }) {
  const [rawText, setRawText] = useState(
    'WIPRO,LONG,ORB Breakout,100,295.40,291.80,301.00\nSBIN,SHORT,Mean Reversion,60,812.00,820.00,799.50'
  );
  const [importing, setImporting] = useState(false);

  const parsedRows = rawText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [symbol, side, setup, qty, entry, stop, exit] = line.split(',').map((p) => p.trim());
      return {
        symbol: (symbol || '').toUpperCase(),
        side: side === 'SHORT' ? 'SHORT' : 'LONG',
        setup: setup || 'ORB Breakout',
        quantity: Number(qty),
        entry_price: Number(entry),
        stop_loss: Number(stop),
        exit_price: exit ? Number(exit) : null,
        status: exit ? 'CLOSED' : 'REVIEW',
        notes: 'Imported from broker fill snippet.',
      };
    })
    .filter((r) => r.symbol && Number.isFinite(r.quantity) && r.quantity > 0 && Number.isFinite(r.entry_price) && Number.isFinite(r.stop_loss));

  const handleImport = async () => {
    if (parsedRows.length === 0) {
      toast.error('No valid CSV trade rows parsed.');
      return;
    }
    setImporting(true);
    try {
      await onCreateBatch(parsedRows);
      toast.success(`Imported ${parsedRows.length} trades into your journal.`);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload & Review Execution Snippet"
      subtitle="Paste CSV lines (SYMBOL,SIDE,SETUP,QTY,ENTRY,STOP,EXIT) to batch-log fills."
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3.5 text-xs font-mono text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
        />

        <div className="rounded-2xl bg-[#f5f5f7] p-4 flex items-center justify-between text-xs tabular-nums">
          <span className="flex items-center gap-2 text-[#6e6e73]">
            <FileSpreadsheet className="w-4 h-4 text-[#0071e3]" />
            Parsed execution rows ready
          </span>
          <span className="font-semibold text-[#1d1d1f]">{parsedRows.length} valid</span>
        </div>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={importing || parsedRows.length === 0} onClick={handleImport}>
            {importing ? 'Importing…' : `Import ${parsedRows.length} rows`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const LEGAL_COPY = {
  privacy: {
    title: 'Privacy Policy',
    subtitle: 'pulse intraday local-first equities ledger',
    paragraphs: [
      'Your journal entries, custom price alerts, and session preferences are stored inside the workspace SQLite database solely to preserve your records across reloads.',
      'Market quotes are fetched server-side from NSE India MCP endpoints and public exchange feeds. No third-party ad trackers or behavioral analytics scripts are loaded.',
    ],
  },
  terms: {
    title: 'Terms of Use',
    subtitle: 'Educational & journaling discipline tool',
    paragraphs: [
      'pulse intraday is a personal execution ledger and market research workspace. Nothing displayed—including Gemini AI risk reviews or live market charts—constitutes SEBI-registered investment advice.',
      'Always verify position sizing, margins, and order execution directly with your regulated broker terminal.',
    ],
  },
  cookies: {
    title: 'Session Storage & Cookies',
    subtitle: 'Minimal functional persistence',
    paragraphs: [
      'We store a single session token in browser localStorage strictly to keep you signed in to your workspace across page refreshes.',
      'You can revoke your session token anytime via Sign out in the top bar or delete exported logs from Settings.',
    ],
  },
  support: {
    title: 'Workspace Support',
    subtitle: 'Data freshness & NSE MCP diagnostics',
    paragraphs: [
      'During NSE cash hours (09:15–15:30 IST), quotes update directly from NSE Market Data MCP. Outside market hours, the latest official closing bar is flagged clearly.',
      'Use CSV or JSON export under Settings to back up your trade history before clearing sessions.',
    ],
  },
};

export function LegalModal({ topic, onClose }) {
  const content = topic ? LEGAL_COPY[topic] : null;
  return (
    <Modal
      open={Boolean(content)}
      onClose={onClose}
      title={content?.title || ''}
      subtitle={content?.subtitle || ''}
      maxWidth="max-w-lg"
    >
      {content && (
        <div className="space-y-4 text-sm leading-relaxed text-[#6e6e73]">
          {content.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <div className="pt-2 flex justify-end">
            <Button variant="default" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
