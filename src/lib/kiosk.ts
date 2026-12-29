import type { DeviceCategory } from '../types/fhem';

const VALID_CATEGORIES = new Set<DeviceCategory>([
  'lighting',
  'climate',
  'power',
  'security',
  'shading',
  'media',
  'sensors',
  'other',
]);

export interface KioskLaunchParams {
  kiosk: boolean;
  room: string | null;
  category: DeviceCategory | null;
  view: 'home' | 'all' | 'plots' | 'energy' | null;
}

/**
 * Parses URL query parameters for direct wall-tablet kiosk launching, e.g.:
 *   /?kiosk=1
 *   /?kiosk=1&room=Wohnzimmer
 *   /?kiosk=true&category=shading
 *   /?kiosk=1&view=all
 */
export function parseKioskLaunchParams(search: string): KioskLaunchParams {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const kioskRaw = (params.get('kiosk') || '').trim().toLowerCase();
  const kiosk = kioskRaw === '1' || kioskRaw === 'true' || kioskRaw === 'yes';

  const roomRaw = (params.get('room') || '').trim();
  const room = roomRaw.length > 0 ? roomRaw : null;

  const catRaw = (params.get('category') || '').trim().toLowerCase();
  const category = VALID_CATEGORIES.has(catRaw as DeviceCategory)
    ? (catRaw as DeviceCategory)
    : null;

  const viewRaw = (params.get('view') || '').trim().toLowerCase();
  const view: 'home' | 'all' | 'plots' | 'energy' | null =
    viewRaw === 'home' ||
    viewRaw === 'all' ||
    viewRaw === 'plots' ||
    viewRaw === 'energy'
      ? viewRaw
      : null;

  return { kiosk, room, category, view };
}

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitFullscreenDocument;
  const el = document.documentElement as WebkitFullscreenElement;
  return Boolean(
    (doc.fullscreenEnabled && typeof el.requestFullscreen === 'function') ||
      (doc.webkitFullscreenEnabled !== false &&
        typeof el.webkitRequestFullscreen === 'function')
  );
}

export function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitFullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function requestDocumentFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as WebkitFullscreenElement;
  try {
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        await el.requestFullscreen();
      }
      return true;
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Fullscreen may be blocked until user gesture or unavailable (e.g. iOS Safari)
  }
  return false;
}

export async function exitDocumentFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as WebkitFullscreenDocument;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (
      doc.webkitFullscreenElement &&
      typeof doc.webkitExitFullscreen === 'function'
    ) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore errors when already exited
  }
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia === 'function') {
    return (
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: standalone)').matches
    );
  }
  return false;
}

export function isWakeLockSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    'wakeLock' in navigator &&
    typeof navigator.wakeLock?.request === 'function'
  );
}
