/**
 * Recovery from stale hashed chunks after a deploy.
 *
 * A tab opened before a deploy still names the old hashed chunks (for example
 * the consent banner, `assets/banner-<hash>.js`). When the tab asks for one that
 * the new publish no longer holds, or the edge answers that one request badly,
 * the dynamic import fails with "Failed to fetch dynamically imported module".
 * The page itself is fine; it is only out of date. So reload it once, which
 * fetches the current index.html and the chunks it names, and keep the error
 * away from telemetry, which would otherwise report every such tab.
 *
 * At most one reload per minute per tab: if the chunk is still missing after the
 * reload, the error goes through as usual instead of looping.
 */

export const CHUNK_RELOAD_KEY = 'hanzo.computer.chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

const CHUNK_ERROR_RE =
  /error loading dynamically imported module|failed to fetch dynamically imported module|importing a module script failed|unable to preload css|loading chunk [\w-]+ failed|failed to load chunk|chunkloaderror/i;

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'string') return CHUNK_ERROR_RE.test(err);
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown; payload?: unknown; reason?: unknown };
    if (typeof rec.name === 'string' && CHUNK_ERROR_RE.test(rec.name)) return true;
    if (typeof rec.message === 'string' && CHUNK_ERROR_RE.test(rec.message)) return true;
    if (rec.payload && rec.payload !== err) return isChunkLoadError(rec.payload);
    if (rec.reason && rec.reason !== err) return isChunkLoadError(rec.reason);
  }
  return false;
}

type Listener = (event: Event) => void;

export interface RecoveryHost {
  addEventListener(type: string, listener: Listener, capture: boolean): void;
}

export interface RecoveryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Wires the reload into `host` (the window), in the capture phase. */
export function installChunkRecovery(
  host: RecoveryHost,
  storage: RecoveryStorage,
  reload: () => void,
  now: () => number = Date.now,
): void {
  const reloadOnce = (): boolean => {
    try {
      const at = now();
      const prev = Number(storage.getItem(CHUNK_RELOAD_KEY) || '0');
      if (Number.isFinite(prev) && prev > 0 && at - prev < CHUNK_RELOAD_COOLDOWN_MS) return false;
      storage.setItem(CHUNK_RELOAD_KEY, String(at));
    } catch {
      // No session storage (private mode, blocked): a reload could loop, so don't.
      return false;
    }
    reload();
    return true;
  };

  // Swallow the error only when the page is about to reload. Otherwise let it
  // through: Vite then rejects the import, and the caller's own fallback runs.
  const handle = (event: Event) => {
    if (!reloadOnce()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  // Vite's preload helper dispatches this before rejecting a failed dynamic import.
  host.addEventListener('vite:preloadError', handle, true);
  // Imports outside Vite's helper, and anything that still escapes.
  host.addEventListener(
    'unhandledrejection',
    (event) => {
      if (isChunkLoadError((event as PromiseRejectionEvent).reason)) handle(event);
    },
    true,
  );
  host.addEventListener(
    'error',
    (event) => {
      const e = event as ErrorEvent;
      if (isChunkLoadError(e.error) || isChunkLoadError(e.message)) handle(event);
    },
    true,
  );
}
