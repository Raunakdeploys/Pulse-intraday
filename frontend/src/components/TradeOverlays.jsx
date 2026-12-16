import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, FileSpreadsheet, Sparkles, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Drawer, Modal } from '@/components/ui/modal';
import { SymbolSearchInput } from '@/components/ui/SymbolSearchInput';
import { pulseApi } from '@/lib/api';
import {
  SAMPLE_ZERODHA_CSV,
  computeIndianIntradayChargesClient,
  parseBrokerOrBackupImport,
} from '@/lib/brokerTradebookParser';
import { validateTradeFields } from '@/lib/journalBackup';
import { cn, formatInr, formatSavedDateTime, formatSignedPct } from '@/lib/utils';

const SETUPS = ['ORB Breakout', 'VWAP Pullback', 'Gap & Go', 'Mean Reversion', 'Range Reclaim', 'Momentum Scalp'];

function FieldError({ message }) {
  if (!message) return null;
  return <p className="mt-1 text-[11px] font-medium text-[#dc2626]">{message}</p>;
}

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function TradeInspectorDrawer({ trade, open, onClose, onSave, onDelete, onRunAiReview }) {
  const [symbol, setSymbol] = useState('');
  const [side, setSide] = useState('LONG');
  const [setup, setSetup] = useState('ORB Breakout');
  const [quantity, setQuantity] = useState('');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [exitPrice, setExitPrice] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [sessionDate, setSessionDate] = useState(getTodayIso());
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formBannerError, setFormBannerError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!trade) return;
    setSymbol(trade.symbol || '');
    setSide(trade.side || 'LONG');
    setSetup(trade.setup || 'ORB Breakout');
    setQuantity(trade.quantity !== null && trade.quantity !== undefined ? String(trade.quantity) : '');
    setEntryPrice(trade.entry_price !== null && trade.entry_price !== undefined ? String(trade.entry_price) : '');
    setStopLoss(trade.stop_loss !== null && trade.stop_loss !== undefined ? String(trade.stop_loss) : '');
    setTargetPrice(trade.target_price !== null && trade.target_price !== undefined ? String(trade.target_price) : '');
    setExitPrice(trade.exit_price !== null && trade.exit_price !== undefined ? String(trade.exit_price) : '');
    setStatus(trade.status || 'OPEN');
    setSessionDate(trade.session_date || getTodayIso());
    setNotes(trade.notes || '');
    setFieldErrors({});
    setFormBannerError('');
    setConfirmingDelete(false);
  }, [trade]);

  const liveMetrics = useMemo(() => {
    const qtyNum = Number(quantity);
    const entryNum = Number(entryPrice);
    const stopNum = Number(stopLoss);
    const targetNum = targetPrice.trim() ? Number(targetPrice) : null;
    const exitNum = exitPrice.trim() ? Number(exitPrice) : null;
    const dir = side === 'SHORT' ? -1 : 1;

    const validBase = Number.isFinite(qtyNum) && qtyNum > 0 && Number.isFinite(entryNum) && entryNum > 0;
    const hasExit = validBase && exitNum !== null && Number.isFinite(exitNum) && exitNum > 0;
    const pnl = hasExit ? Number(((exitNum - entryNum) * qtyNum * dir).toFixed(2)) : Number(trade?.pnl || 0);
    const pnlPct = hasExit ? Number((((exitNum - entryNum) / entryNum) * 100 * dir).toFixed(2)) : Number(trade?.pnl_pct || 0);

    const riskPerShare = Number.isFinite(entryNum) && Number.isFinite(stopNum) ? Math.abs(entryNum - stopNum) : 0;
    const rewardPerShare =
      Number.isFinite(entryNum) && targetNum !== null && Number.isFinite(targetNum) ? Math.abs(targetNum - entryNum) : null;
    const plannedRR = riskPerShare > 0 && rewardPerShare !== null ? (rewardPerShare / riskPerShare).toFixed(2) : '—';

    return { pnl, pnlPct, plannedRR, hasExit };
  }, [quantity, entryPrice, stopLoss, targetPrice, exitPrice, side, trade?.pnl, trade?.pnl_pct]);

  if (!trade) return null;

  const isProfit = liveMetrics.pnl >= 0;
  const isOpenPending = !liveMetrics.hasExit && Number(liveMetrics.pnl) === 0;
  const setupOptions = SETUPS.includes(setup) ? SETUPS : [setup, ...SETUPS];

  const handleSave = async (e) => {
    e.preventDefault();
    setFormBannerError('');

    const validation = validateTradeFields({
      symbol,
      side,
      setup,
      quantity,
      entry_price: entryPrice,
      stop_loss: stopLoss,
      target_price: targetPrice,
      exit_price: exitPrice,
      status,
      session_date: sessionDate,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setFormBannerError(Object.values(validation.errors)[0]);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      await onSave(trade.id, {
        symbol: symbol.trim().toUpperCase(),
        side,
        setup: setup.trim(),
        quantity: Number(quantity),
        entry_price: Number(entryPrice),
        stop_loss: Number(stopLoss),
        target_price: targetPrice.trim() === '' ? null : Number(targetPrice),
        exit_price: exitPrice.trim() === '' ? null : Number(exitPrice),
        status,
        session_date: sessionDate,
        notes: notes.trim(),
      });
      toast.success(`${symbol.trim().toUpperCase()} trade updated.`);
      onClose();
    } catch (err) {
      setFormBannerError(err.message);
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDelete(trade.id);
      toast.success(`${trade.symbol} deleted from journal.`);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const loggedLabel = formatSavedDateTime(trade.created_at, trade.session_date);
  const updatedDiffers =
    trade.updated_at && trade.created_at && Math.abs(Date.parse(trade.updated_at) - Date.parse(trade.created_at)) > 5000;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`${trade.symbol} · ${trade.side === 'LONG' ? 'Buy (LONG)' : 'Sell (SHORT)'}`}
      subtitle={`${trade.company_name || trade.symbol} · ${trade.setup}`}
    >
      <div className="space-y-5">
        {/* Saved & Updated Timestamps */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6e6e73] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#86868b]" />
            Saved: <strong className="font-medium text-[#1d1d1f]">{loggedLabel}</strong>
          </span>
          {updatedDiffers && (
            <span>
              Edited: <strong className="font-medium text-[#1d1d1f]">{formatSavedDateTime(trade.updated_at)}</strong>
            </span>
          )}
        </div>

        {/* Highlight PnL Strip */}
        <div className="rounded-xl bg-[#f5f5f7] border border-black/[0.05] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 tabular-nums">
          <div>
            <p className="text-xs text-[#6e6e73]">{isOpenPending ? 'Position Status' : 'Realized Profit / Loss'}</p>
            {isOpenPending ? (
              <p className="text-xl font-semibold tracking-[-0.02em] mt-0.5 text-[#0071e3]">
                Open · Tracking
              </p>
            ) : (
              <p
                className={cn(
                  'text-2xl font-semibold tracking-[-0.03em] mt-0.5',
                  isProfit ? 'text-[#16a34a]' : 'text-[#dc2626]'
                )}
              >
                {liveMetrics.pnl >= 0 ? '+' : ''}
                {formatInr(liveMetrics.pnl)}
              </p>
            )}
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs text-[#6e6e73]">Return / Planned R:R</p>
            <p className="text-sm font-semibold text-[#1d1d1f] mt-0.5">
              {isOpenPending ? 'No exit yet' : formatSignedPct(liveMetrics.pnlPct)} · {liveMetrics.plannedRR}R
            </p>
          </div>
        </div>

        {formBannerError && (
          <div className="rounded-2xl bg-[#fee2e2]/65 border border-[#fca5a5]/70 px-3.5 py-2.5 text-xs text-[#b91c1c] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{formBannerError}</span>
          </div>
        )}

        {/* Full Editable Trade Form */}
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">NSE Symbol</label>
              <SymbolSearchInput value={symbol} onChange={setSymbol} />
              <FieldError message={fieldErrors.symbol} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Direction</label>
              <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-full">
                <option value="LONG">LONG (Buy first)</option>
                <option value="SHORT">SHORT (Sell first)</option>
              </Select>
              <FieldError message={fieldErrors.side} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Setup Strategy</label>
              <Select value={setup} onChange={(e) => setSetup(e.target.value)} className="w-full">
                {setupOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              <FieldError message={fieldErrors.setup} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Session Date</label>
              <Input
                type="date"
                className="tabular-nums"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
              />
              <FieldError message={fieldErrors.session_date} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Quantity (shares)</label>
              <Input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
              <FieldError message={fieldErrors.quantity} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Entry Price (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
              />
              <FieldError message={fieldErrors.entry_price} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                Stop Loss (₹) <span className="text-[10px] text-[#86868b]">({side === 'LONG' ? 'below entry' : 'above entry'})</span>
              </label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
              />
              <FieldError message={fieldErrors.stop_loss} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Target Price (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                placeholder="Optional"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
              />
              <FieldError message={fieldErrors.target_price} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Trade Status</label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
                <option value="OPEN">OPEN</option>
                <option value="CLOSED">CLOSED</option>
                <option value="REVIEW">REVIEW</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">Exit Price (₹)</label>
              <Input
                type="number"
                min="0.05"
                step="0.05"
                inputMode="decimal"
                placeholder="Optional if open"
                value={exitPrice}
                onChange={(e) => {
                  const val = e.target.value;
                  setExitPrice(val);
                  if (val.trim() !== '' && status === 'OPEN') {
                    setStatus('CLOSED');
                  }
                }}
              />
              <FieldError message={fieldErrors.exit_price} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1">Execution & discipline notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document why you entered, what went well, or what rule to improve..."
              className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-black/[0.06]">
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
              AI Audit
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {confirmingDelete ? (
                <>
                  <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setConfirmingDelete(false)}>
                    Cancel
                  </Button>
                  <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={handleDelete}>
                    <Check className="w-3.5 h-3.5" />
                    Confirm delete
                  </Button>
                </>
              ) : (
                <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={() => setConfirmingDelete(true)}>
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </Button>
              )}
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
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
  const [sessionDate, setSessionDate] = useState(getTodayIso());
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [bannerError, setBannerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setFieldErrors({});
      setBannerError('');
      setSessionDate(getTodayIso());
    }
  }, [open]);

  const riskPreview = useMemo(() => {
    const qtyNum = Number(quantity);
    const entryNum = Number(entryPrice);
    const stopNum = Number(stopLoss);
    const targetNum = targetPrice.trim() ? Number(targetPrice) : null;
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(entryNum) || entryNum <= 0 || !Number.isFinite(stopNum) || stopNum <= 0) {
      return null;
    }
    const riskPerShare = Math.abs(entryNum - stopNum);
    const maxRisk = riskPerShare * qtyNum;
    const rewardPerShare = targetNum !== null && Number.isFinite(targetNum) && targetNum > 0 ? Math.abs(targetNum - entryNum) : null;
    const rr = riskPerShare > 0 && rewardPerShare !== null ? (rewardPerShare / riskPerShare).toFixed(2) : null;
    return { maxRisk, rr, capital: entryNum * qtyNum };
  }, [quantity, entryPrice, stopLoss, targetPrice]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBannerError('');

    const finalStatus = exitPrice.trim() !== '' && status === 'OPEN' ? 'CLOSED' : status;
    const validation = validateTradeFields({
      symbol,
      side,
      setup,
      quantity,
      entry_price: entryPrice,
      stop_loss: stopLoss,
      target_price: targetPrice,
      exit_price: exitPrice,
      status: finalStatus,
      session_date: sessionDate,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setBannerError(Object.values(validation.errors)[0]);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onCreate({
        symbol: symbol.trim().toUpperCase(),
        side,
        setup,
        quantity: Number(quantity),
        entry_price: Number(entryPrice),
        stop_loss: Number(stopLoss),
        target_price: targetPrice.trim() ? Number(targetPrice) : null,
        exit_price: exitPrice.trim() ? Number(exitPrice) : null,
        status: finalStatus,
        session_date: sessionDate,
        notes: notes.trim(),
      });
      toast.success(`Logged ${symbol.trim().toUpperCase()} setup.`);
      setEntryPrice('');
      setStopLoss('');
      setTargetPrice('');
      setExitPrice('');
      setStatus('OPEN');
      setNotes('');
      onClose();
    } catch (err) {
      setBannerError(err.message);
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log paper / intraday trade"
      subtitle="Record your stock, buy/sell direction, and max loss stop before taking action."
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {bannerError && (
          <div className="rounded-2xl bg-[#fee2e2]/65 border border-[#fca5a5]/70 px-3.5 py-2.5 text-xs text-[#b91c1c] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{bannerError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">NSE Symbol</label>
            <SymbolSearchInput
              placeholder="RELIANCE, INFY, TRENT…"
              value={symbol}
              onChange={setSymbol}
            />
            <FieldError message={fieldErrors.symbol} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Direction</label>
            <Select value={side} onChange={(e) => setSide(e.target.value)} className="w-full">
              <option value="LONG">LONG (Buy low → sell high)</option>
              <option value="SHORT">SHORT (Sell high → buy low)</option>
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
              step="1"
              inputMode="numeric"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <FieldError message={fieldErrors.quantity} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Entry (₹)</label>
            <Input
              type="number"
              min="0.05"
              step="0.05"
              inputMode="decimal"
              placeholder="1315.00"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
            />
            <FieldError message={fieldErrors.entry_price} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">
              Stop Loss (₹) <span className="text-[10px] text-[#86868b]">({side === 'LONG' ? '< entry' : '> entry'})</span>
            </label>
            <Input
              type="number"
              min="0.05"
              step="0.05"
              inputMode="decimal"
              placeholder={side === 'LONG' ? '1304.00' : '1328.00'}
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
            />
            <FieldError message={fieldErrors.stop_loss} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Target (₹)</label>
            <Input
              type="number"
              min="0.05"
              step="0.05"
              inputMode="decimal"
              placeholder="1335.00"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
            />
            <FieldError message={fieldErrors.target_price} />
          </div>
        </div>

        {riskPreview && (
          <div className="rounded-2xl bg-[#f5f5f7] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums text-[#424245]">
            <span>
              Position value: <strong className="text-[#1d1d1f]">{formatInr(riskPreview.capital)}</strong>
            </span>
            <span>
              Max stop loss risk: <strong className="text-[#dc2626]">{formatInr(riskPreview.maxRisk)}</strong>
            </span>
            {riskPreview.rr && (
              <span>
                Reward-to-Risk: <strong className="text-[#16a34a]">1 : {riskPreview.rr}</strong>
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Exit Price (if closed)</label>
            <Input
              type="number"
              min="0.05"
              step="0.05"
              inputMode="decimal"
              placeholder="Leave blank if OPEN"
              value={exitPrice}
              onChange={(e) => {
                const val = e.target.value;
                setExitPrice(val);
                if (val.trim() !== '' && status === 'OPEN') {
                  setStatus('CLOSED');
                }
              }}
            />
            <FieldError message={fieldErrors.exit_price} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Status</label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
              <option value="OPEN">OPEN (Active)</option>
              <option value="CLOSED">CLOSED (Completed)</option>
              <option value="REVIEW">REVIEW (Audit later)</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Session Date</label>
            <Input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} />
            <FieldError message={fieldErrors.session_date} />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6e6e73] mb-1.5">Reason for taking this trade (notes)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Price bounced off morning support with steady buying volume..."
            className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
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
  const [importMode, setImportMode] = useState('auto');
  const [rawText, setRawText] = useState(
    'WIPRO,LONG,ORB Breakout,100,295.40,291.80,301.00\nSBIN,SHORT,Mean Reversion,60,812.00,820.00,799.50'
  );
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [parsingBroker, setParsingBroker] = useState(false);
  const [brokerPreview, setBrokerPreview] = useState(null);
  const fileInputRef = useRef(null);

  const localParsed = useMemo(() => parseBrokerOrBackupImport(rawText), [rawText]);
  const parsed = useMemo(() => {
    if (brokerPreview && Array.isArray(brokerPreview.rows) && brokerPreview.rows.length > 0) {
      return {
        format: brokerPreview.brokerLabel || brokerPreview.brokerDetected || 'broker-csv',
        rows: brokerPreview.rows,
        invalidLines: brokerPreview.invalidLines || [],
        rawFillCount: brokerPreview.rawFillCount,
      };
    }
    return {
      ...localParsed,
      format: localParsed.brokerLabel || localParsed.format,
    };
  }, [brokerPreview, localParsed]);

  const chargeSummary = useMemo(() => {
    let grossPnl = 0;
    let totalCharges = 0;
    let netAfterCharges = 0;
    let closedCount = 0;
    for (const row of parsed.rows) {
      const c = computeIndianIntradayChargesClient(row);
      if (c.hasExit) {
        closedCount += 1;
        grossPnl += c.grossPnl;
        totalCharges += c.totalCharges;
        netAfterCharges += c.netAfterCharges;
      }
    }
    return {
      closedCount,
      grossPnl: Number(grossPnl.toFixed(2)),
      totalCharges: Number(totalCharges.toFixed(2)),
      netAfterCharges: Number(netAfterCharges.toFixed(2)),
    };
  }, [parsed.rows]);

  useEffect(() => {
    const trimmed = rawText.trim();
    if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      setBrokerPreview(null);
      return;
    }
    // Trigger server multi-broker CSV auto-detection when header looks like Zerodha/Dhan/Upstox/Groww/Angel One or user picks a broker
    const firstLine = trimmed.split('\n')[0]?.toLowerCase() || '';
    const looksLikeBrokerCsv =
      importMode !== 'auto' ||
      firstLine.includes('trade_type') ||
      firstLine.includes('tradingsymbol') ||
      firstLine.includes('trading_symbol') ||
      firstLine.includes('stock_name') ||
      firstLine.includes('scrip_name') ||
      firstLine.includes('transaction_type') ||
      firstLine.includes('buy_sell');

    if (!looksLikeBrokerCsv) {
      setBrokerPreview(null);
      return;
    }

    let cancelled = false;
    setParsingBroker(true);
    const timer = window.setTimeout(() => {
      pulseApi
        .parseBrokerTrades({ rawText: trimmed, broker: importMode })
        .then((res) => {
          if (!cancelled) setBrokerPreview(res);
        })
        .catch(() => {
          if (!cancelled) setBrokerPreview(null);
        })
        .finally(() => {
          if (!cancelled) setParsingBroker(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawText, importMode]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRawText(content);
      setFileName(file.name);
      toast.info(`Loaded ${file.name} for preview.`);
    } catch {
      toast.error('Could not read selected file.');
    }
    e.target.value = '';
  };

  const handleImport = async () => {
    if (parsed.rows.length === 0) {
      toast.error('No valid trade rows found. Upload a Zerodha, Dhan, Upstox, Groww, Angel One, or Pulse CSV/JSON file.');
      return;
    }
    setImporting(true);
    try {
      const cleanRows = parsed.rows.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith('_preview')))
      );
      const res = await onCreateBatch(cleanRows);
      const imported = res?.importedCount ?? cleanRows.length;
      const dupes = res?.skippedDuplicates?.length || 0;
      const invalidServer = res?.invalidRows?.length || 0;

      if (imported > 0) {
        toast.success(
          `Imported ${imported} trade${imported === 1 ? '' : 's'}${dupes ? ` (${dupes} duplicate${dupes === 1 ? '' : 's'} skipped)` : ''}.`
        );
        onClose();
      } else if (dupes > 0) {
        toast.info(`All ${dupes} trade${dupes === 1 ? ' is' : 's are'} already in your journal (duplicates skipped).`);
      } else if (invalidServer > 0) {
        toast.error(res.invalidRows[0]?.error || 'Import rows rejected by validation.');
      }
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
      title="Import Broker Tradebook or Backup"
      subtitle="Upload Zerodha Kite, DhanHQ, Upstox, Groww, Angel One CSVs or restore a pulse intraday backup."
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-[#6e6e73]">Broker / CSV Format</label>
          <Select
            value={importMode}
            onChange={(e) => setImportMode(e.target.value)}
            className="h-9 text-xs w-full sm:w-56"
          >
            <option value="auto">Auto-Detect (Recommended)</option>
            <option value="zerodha">Zerodha Kite Console CSV</option>
            <option value="dhan">DhanHQ Tradebook CSV</option>
            <option value="upstox">Upstox Trade Report CSV</option>
            <option value="groww">Groww Order History CSV</option>
            <option value="angelone">Angel One Tradebook CSV</option>
            <option value="pulse">Pulse Intraday Backup</option>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f5f5f7] p-3.5">
          <div className="text-xs text-[#6e6e73]">
            <p className="font-medium text-[#1d1d1f]">
              {fileName ? `Loaded file: ${fileName}` : 'Choose a tradebook CSV or backup (.csv, .tsv, .json)'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              Intraday BUY/SELL legs on the same day auto-pair into closed trades with realized P&amp;L.
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.csv,.tsv,.txt,application/json,text/csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setImportMode('zerodha');
                setRawText(SAMPLE_ZERODHA_CSV);
                setFileName('sample-zerodha-tradebook.csv');
                toast.info('Loaded sample Zerodha Kite tradebook CSV.');
              }}
            >
              Sample Zerodha CSV
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="w-3.5 h-3.5" />
              Choose file
            </Button>
          </div>
        </div>

        <textarea
          rows={6}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            setFileName('');
          }}
          placeholder="Paste Zerodha/Dhan/Upstox/Groww CSV rows or JSON backup content here..."
          className="w-full rounded-xl border border-black/10 bg-[#f5f5f7]/70 p-3.5 text-xs font-mono text-[#1d1d1f] focus:bg-white focus:outline-none focus-visible:border-[#0071e3] focus-visible:ring-3 focus-visible:ring-[#0071e3]/15"
        />

        <div className="rounded-2xl bg-[#f5f5f7] p-3.5 sm:p-4 space-y-2 text-xs tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[#6e6e73]">
              <FileSpreadsheet className="w-4 h-4 text-[#0071e3]" />
              Detected format:{' '}
              <strong className="text-[#1d1d1f] uppercase">
                {parsingBroker ? 'Scanning broker columns…' : parsed.format}
              </strong>
            </span>
            <span className="font-semibold text-[#1d1d1f]">
              {parsed.rows.length} trade{parsed.rows.length === 1 ? '' : 's'} ready · {parsed.invalidLines.length} skipped
            </span>
          </div>
          {chargeSummary.closedCount > 0 && (
            <div className="pt-2 border-t border-black/[0.06] grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <span className="text-[#6e6e73]">Gross P&amp;L: </span>
                <strong className={chargeSummary.grossPnl >= 0 ? 'text-[#00b386]' : 'text-[#dc2626]'}>
                  {chargeSummary.grossPnl >= 0 ? '+' : ''}
                  {formatInr(chargeSummary.grossPnl)}
                </strong>
              </div>
              <div>
                <span className="text-[#6e6e73]">Est. NSE Charges: </span>
                <strong className="text-[#d97706]">-{formatInr(chargeSummary.totalCharges)}</strong>
              </div>
              <div>
                <span className="text-[#6e6e73]">Net Take-Home: </span>
                <strong className={chargeSummary.netAfterCharges >= 0 ? 'text-[#00b386]' : 'text-[#dc2626]'}>
                  {chargeSummary.netAfterCharges >= 0 ? '+' : ''}
                  {formatInr(chargeSummary.netAfterCharges)}
                </strong>
              </div>
            </div>
          )}
          {parsed.invalidLines.length > 0 && (
            <div className="pt-2 border-t border-black/[0.06] space-y-1 text-[11px] text-[#dc2626]">
              {parsed.invalidLines.slice(0, 3).map((item, idx) => (
                <p key={idx}>• {item.message}</p>
              ))}
              {parsed.invalidLines.length > 3 && (
                <p>+ {parsed.invalidLines.length - 3} more row issue(s)</p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={importing || parsingBroker || parsed.rows.length === 0} onClick={handleImport}>
            {importing ? 'Importing…' : `Import ${parsed.rows.length} trade${parsed.rows.length === 1 ? '' : 's'}`}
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
      'Your journal entries, custom price alerts, and session preferences are saved to your account ledger and backed up locally in your browser so your records persist reliably across refreshes.',
      'Market quotes are fetched server-side from NSE India MCP endpoints and public exchange feeds. No third-party ad trackers or behavioral analytics scripts are loaded.',
    ],
  },
  terms: {
    title: 'Terms of Use',
    subtitle: 'Educational & journaling discipline tool',
    paragraphs: [
      'pulse intraday is a personal execution ledger and market research workspace. Nothing displayed—including AI risk reviews or live market charts—constitutes SEBI-registered investment advice.',
      'Always verify position sizing, margins, and order execution directly with your regulated broker terminal.',
    ],
  },
  cookies: {
    title: 'Session Storage & Cookies',
    subtitle: 'Minimal functional persistence',
    paragraphs: [
      'We store your signed session token and an encrypted-free local backup of your journal trades in browser localStorage strictly to keep your journal intact across refreshes.',
      'You can revoke your session token anytime via Sign out in the top bar or export your records from Journal or Settings.',
    ],
  },
  support: {
    title: 'Workspace Support',
    subtitle: 'Data freshness & NSE MCP diagnostics',
    paragraphs: [
      'During NSE cash hours (09:15–15:30 IST), quotes update directly from NSE Market Data MCP. Outside market hours, the latest official closing bar is flagged clearly.',
      'Use Export CSV or Export JSON directly inside Trade Journal or Settings to back up or move your trade history anytime.',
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
