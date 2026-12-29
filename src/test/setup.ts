/**
 * Vitest jsdom setup: ensures `globalThis.localStorage` and
 * `globalThis.sessionStorage` always point to a working Web Storage
 * implementation across Node.js 22–26+.
 *
 * Node.js 25/26 exposes a built-in `globalThis.localStorage` getter that emits
 * an ExperimentalWarning and resolves to `undefined` when `--localstorage-file`
 * is not provided, which prevents Vitest 3's jsdom environment from copying
 * `window.localStorage` onto `globalThis`.
 */

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      const k = String(key);
      return store.has(k) ? (store.get(k) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(String(key));
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

function isWorkingStorage(candidate: unknown): candidate is Storage {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Storage).getItem === 'function' &&
    typeof (candidate as Storage).setItem === 'function' &&
    typeof (candidate as Storage).removeItem === 'function' &&
    typeof (candidate as Storage).clear === 'function'
  );
}

function ensureWebStorage(name: 'localStorage' | 'sessionStorage'): void {
  if (typeof window === 'undefined') return;

  let windowStorage: unknown;
  try {
    windowStorage = (window as unknown as Record<string, unknown>)[name];
  } catch {
    windowStorage = undefined;
  }

  const working = isWorkingStorage(windowStorage)
    ? windowStorage
    : createMemoryStorage();

  // Overwrite any Node.js 25/26 placeholder getter on globalThis directly
  // without invoking it first.
  Object.defineProperty(globalThis, name, {
    value: working,
    configurable: true,
    writable: true,
    enumerable: true,
  });

  if (!isWorkingStorage(windowStorage)) {
    Object.defineProperty(window, name, {
      value: working,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  }
}

ensureWebStorage('localStorage');
ensureWebStorage('sessionStorage');
