import test from "node:test";
import assert from "node:assert/strict";
import { hapticError, hapticSuccess, withHaptics } from "./nativeHaptics";

const g = globalThis as any;
function withWindow(win: any, fn: () => void) {
  const had = "window" in g, prev = g.window;
  g.window = win;
  try { fn(); } finally { if (had) g.window = prev; else delete g.window; }
}

test("haptics: no window, no Capacitor, or plain browser is a strict no-op", () => {
  assert.doesNotThrow(() => { hapticSuccess(); hapticError(); });
  const calls: string[] = [];
  const Haptics = { impact: () => calls.push("impact"), notification: () => calls.push("notification") };
  withWindow({}, () => { hapticSuccess(); hapticError(); });
  withWindow({ Capacitor: { isNativePlatform: () => false, Plugins: { Haptics } } }, () => { hapticSuccess(); hapticError(); });
  withWindow({ Capacitor: { Plugins: { Haptics } } }, () => { hapticSuccess(); hapticError(); });
  assert.deepEqual(calls, []);
});

test("haptics: inside the app, light impact on success and error notification on failure", () => {
  const calls: unknown[] = [];
  const Haptics = { impact: (o: unknown) => { calls.push(["impact", o]); return Promise.resolve(); }, notification: (o: unknown) => { calls.push(["notification", o]); return Promise.resolve(); } };
  withWindow({ Capacitor: { isNativePlatform: () => true, Plugins: { Haptics } } }, () => { hapticSuccess(); hapticError(); });
  assert.deepEqual(calls, [["impact", { style: "LIGHT" }], ["notification", { type: "ERROR" }]]);
});

test("haptics: a throwing or rejecting plugin never breaks the action", async () => {
  const Haptics = { impact: () => { throw new Error("boom"); }, notification: () => Promise.reject(new Error("no")) };
  withWindow({ Capacitor: { isNativePlatform: () => true, Plugins: { Haptics } } }, () => {
    assert.doesNotThrow(() => { hapticSuccess(); hapticError(); });
  });
  withWindow({ Capacitor: { isNativePlatform: () => true, Plugins: {} } }, () => {
    assert.doesNotThrow(() => { hapticSuccess(); hapticError(); });
  });
  await new Promise(r => setTimeout(r, 0));
});

test("withHaptics: passes the result and the error through unchanged", async () => {
  const calls: string[] = [];
  const Haptics = { impact: () => { calls.push("ok"); }, notification: () => { calls.push("err"); } };
  const g2 = globalThis as any; const prev = g2.window; g2.window = { Capacitor: { isNativePlatform: () => true, Plugins: { Haptics } } };
  try {
    assert.equal(await withHaptics(async () => 7), 7);
    const boom = new Error("x");
    await assert.rejects(withHaptics(async () => { throw boom; }), (e) => e === boom);
  } finally { if (prev === undefined) delete g2.window; else g2.window = prev; }
  assert.deepEqual(calls, ["ok", "err"]);
});
