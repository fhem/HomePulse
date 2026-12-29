import { useCallback, useEffect, useRef, useState } from 'react';
import {
  exitDocumentFullscreen,
  isDocumentFullscreen,
  isFullscreenSupported,
  isStandaloneDisplayMode,
  isWakeLockSupported,
  requestDocumentFullscreen,
} from '../lib/kiosk';

export interface UseKioskModeOptions {
  initialKiosk?: boolean;
  lockedByUrl?: boolean;
  keepAwake: boolean;
}

export interface KioskModeController {
  isKiosk: boolean;
  isFullscreen: boolean;
  isStandalone: boolean;
  fullscreenSupported: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  enterKiosk: () => Promise<void>;
  exitKiosk: () => Promise<void>;
  toggleKiosk: () => Promise<void>;
  toggleFullscreen: () => Promise<void>;
}

export function useKioskMode({
  initialKiosk = false,
  lockedByUrl = false,
  keepAwake,
}: UseKioskModeOptions): KioskModeController {
  const [isKiosk, setIsKiosk] = useState<boolean>(initialKiosk);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    isDocumentFullscreen()
  );
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const enteredNativeFsRef = useRef<boolean>(false);

  const fullscreenSupported = isFullscreenSupported();
  const wakeLockSupported = isWakeLockSupported();
  const isStandalone = isStandaloneDisplayMode();

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    setWakeLockActive(false);
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Ignore already-released sentinel
      }
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (!wakeLockSupported || !keepAwake) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    if (wakeLockRef.current && !wakeLockRef.current.released) {
      setWakeLockActive(true);
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        }
      });
    } catch {
      setWakeLockActive(false);
    }
  }, [wakeLockSupported, keepAwake]);

  const enterKiosk = useCallback(async () => {
    setIsKiosk(true);
    const entered = await requestDocumentFullscreen();
    if (entered) {
      enteredNativeFsRef.current = true;
    }
  }, []);

  const exitKiosk = useCallback(async () => {
    enteredNativeFsRef.current = false;
    setIsKiosk(false);
    await exitDocumentFullscreen();
    await releaseWakeLock();
  }, [releaseWakeLock]);

  const toggleKiosk = useCallback(async () => {
    if (isKiosk) {
      await exitKiosk();
    } else {
      await enterKiosk();
    }
  }, [isKiosk, enterKiosk, exitKiosk]);

  const toggleFullscreen = useCallback(async () => {
    if (isDocumentFullscreen()) {
      enteredNativeFsRef.current = false;
      await exitDocumentFullscreen();
    } else {
      const entered = await requestDocumentFullscreen();
      if (entered) {
        enteredNativeFsRef.current = true;
      }
    }
  }, []);

  // Track native browser fullscreen changes (e.g. Esc key or system gesture)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      const fs = isDocumentFullscreen();
      setIsFullscreen(fs);
      if (fs) {
        enteredNativeFsRef.current = true;
      } else if (enteredNativeFsRef.current && !lockedByUrl) {
        // When user pressed browser Esc after entering fullscreen manually, exit kiosk UI too
        enteredNativeFsRef.current = false;
        setIsKiosk(false);
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, [lockedByUrl]);

  // Manage Screen Wake Lock lifecycle & re-acquisition on tab visibility return
  useEffect(() => {
    if (!isKiosk || !keepAwake) {
      void releaseWakeLock();
      return;
    }

    void acquireWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void releaseWakeLock();
    };
  }, [isKiosk, keepAwake, acquireWakeLock, releaseWakeLock]);

  // Sync data-kiosk attribute on <html> for safe-area and touch styling
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isKiosk) {
      document.documentElement.setAttribute('data-kiosk', 'true');
    } else {
      document.documentElement.removeAttribute('data-kiosk');
    }
    return () => {
      document.documentElement.removeAttribute('data-kiosk');
    };
  }, [isKiosk]);

  // Keyboard shortcut: Shift+K toggles Kiosk Mode when not editing an input
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isEditable) return;

      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        void toggleKiosk();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleKiosk]);

  return {
    isKiosk,
    isFullscreen,
    isStandalone,
    fullscreenSupported,
    wakeLockSupported,
    wakeLockActive,
    enterKiosk,
    exitKiosk,
    toggleKiosk,
    toggleFullscreen,
  };
}
