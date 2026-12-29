import { useEffect, useState } from 'react';

export function formatRelativeAge(timestampMs: number | null, nowMs: number): string {
  if (!timestampMs) return 'Never synced';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ${diffMin % 60}m ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export function formatTtlRemaining(
  lastSyncedAt: number | null,
  ttlMs: number,
  nowMs: number
): string {
  if (!lastSyncedAt) return 'Cache empty';
  const remainingMs = lastSyncedAt + ttlMs - nowMs;
  if (remainingMs <= 0) return 'Cache expired';
  const mins = Math.ceil(remainingMs / 60000);
  if (mins < 60) return `TTL ${mins}m left`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `TTL ${hours}h ${remMins}m` : `TTL ${hours}h`;
}

export function useNowTick(intervalMs = 15000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
