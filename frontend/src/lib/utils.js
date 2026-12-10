import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function formatInr(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatIndex(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return Number(val).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedPct(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function formatDelay(seconds) {
  if (seconds === null || seconds === undefined) return 'Unknown age';
  if (seconds < 60) return `${seconds}s delay`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m delay`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m delay`;
}

export function formatSavedDateTime(isoString, fallbackDate = '') {
  if (!isoString) return fallbackDate || '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return fallbackDate || '—';
  try {
    const dayMonth = date.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
    });
    const timePart = date.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${dayMonth} · ${timePart} IST`;
  } catch {
    return fallbackDate || isoString.slice(0, 16).replace('T', ' ');
  }
}

