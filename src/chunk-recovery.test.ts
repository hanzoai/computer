import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CHUNK_RELOAD_COOLDOWN_MS,
  installChunkRecovery,
  isChunkLoadError,
} from './chunk-recovery.ts';

const STALE = 'Failed to fetch dynamically imported module: https://hanzo.computer/assets/banner-Dq0OhBkZ.js';

test('isChunkLoadError knows chunk failures from each browser and nothing else', () => {
  assert.equal(isChunkLoadError(new TypeError(STALE)), true);
  assert.equal(isChunkLoadError(new TypeError('error loading dynamically imported module: https://hanzo.computer/assets/x.js')), true);
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError({ payload: new TypeError(STALE) }), true);
  assert.equal(isChunkLoadError(new Error('Cannot read properties of undefined')), false);
  assert.equal(isChunkLoadError(undefined), false);
});

function harness() {
  const listeners = new Map<string, Array<(e: Event) => void>>();
  const store = new Map<string, string>();
  let clock = 1_000_000;
  let reloads = 0;
  installChunkRecovery(
    { addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]) },
    { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    () => void reloads++,
    () => clock,
  );
  const fire = (type: string, fields: Record<string, unknown>) => {
    const ev = { prevented: false, stopped: false, ...fields } as Record<string, unknown>;
    ev.preventDefault = () => { ev.prevented = true; };
    ev.stopImmediatePropagation = () => { ev.stopped = true; };
    for (const fn of listeners.get(type) ?? []) fn(ev as unknown as Event);
    return ev;
  };
  return {
    fire,
    reloads: () => reloads,
    tick: (ms: number) => { clock += ms; },
  };
}

test('a stale chunk reloads the page once and hides the error', () => {
  const h = harness();
  const ev = h.fire('vite:preloadError', { payload: new TypeError(STALE) });
  assert.equal(h.reloads(), 1);
  assert.equal(ev.prevented, true);
  assert.equal(ev.stopped, true);
});

test('a second failure within the cooldown goes through instead of looping', () => {
  const h = harness();
  h.fire('vite:preloadError', { payload: new TypeError(STALE) });
  const again = h.fire('vite:preloadError', { payload: new TypeError(STALE) });
  assert.equal(h.reloads(), 1);
  assert.equal(again.prevented, false);

  h.tick(CHUNK_RELOAD_COOLDOWN_MS + 1);
  h.fire('unhandledrejection', { reason: new TypeError(STALE) });
  assert.equal(h.reloads(), 2);
});

test('other errors are left alone', () => {
  const h = harness();
  const ev = h.fire('unhandledrejection', { reason: new Error('boom') });
  h.fire('error', { error: new Error('boom'), message: 'boom' });
  assert.equal(h.reloads(), 0);
  assert.equal(ev.prevented, false);
});
