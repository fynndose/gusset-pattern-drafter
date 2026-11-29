// Round r35: dialogs fit the window and can always be closed. An import report taller than the window had its OK below the window, and a
// press outside closed every dialog, the import options with what was ticked in them too. Here the rules in the fake page; the geometry,
// the scrollbar and the real mouse and keys: scripts/smoke-browser.js (PDRAFT_SMOKE_ONLY=r35).
"use strict";
const assert = require("assert");
const { spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const T = [];
const test = (name, fn) => T.push({ name, fn });

function boot(script) {
  const f = path.join(require("os").tmpdir(), "pdraft-r35-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".json");
  fs.writeFileSync(f, JSON.stringify({ script }));
  let r;
  try { r = spawnSync(process.execPath, [path.join(__dirname, "boot-child.js"), "@" + f], { encoding: "utf8", timeout: 300000, maxBuffer: 1 << 28 }); } finally { fs.unlinkSync(f); }
  if (r.status !== 0) throw new Error("boot process failed: " + (r.error || r.stderr));
  const o = JSON.parse(r.stdout);
  assert.deepStrictEqual(o.errors, [], JSON.stringify(o.errors));
  return o.result;
}

test("r35 / 1: a box that only tells something closes on a press and release on its backdrop; a press inside, a drag out of it or into it, and the right button close nothing; a question ignores the backdrop", () => {
  const o = boot(`
    const out = {}, box = {};
    const go = (readonly, downOn, upOn, button) => {
      let picked = null;
      const on = {}, host = { addEventListener(t, f) { on[t] = f; }, remove() {}, contains() { return false; } };
      const m = { host, title: "T", readonly, buttons: [{ k: "go", primary: true, f: () => { picked = "go"; } }, { k: "ok", esc: true, f: () => { picked = "ok"; } }] };
      app.ev("(m) => { modalNow = m; }")(m);
      app.ev("modalBackdrop")(m);
      const ev = (at) => ({ target: at === "back" ? host : box, button: button || 0, preventDefault() {} });
      on.mousedown(ev(downOn)); on.mouseup(ev(upOn));
      app.ev("closeModal")();
      return picked;
    };
    out.back = go(true, "back", "back"); out.inside = go(true, "box", "box"); out.dragOut = go(true, "box", "back");
    out.dragIn = go(true, "back", "box"); out.right = go(true, "back", "back", 2); out.question = go(false, "back", "back");
    return out;`);
  assert.deepStrictEqual(o, { back: "ok", inside: null, dragOut: null, dragIn: null, right: null, question: null }, "the Esc button, never the primary one that does something");
});

test("r35 / 2: a press outside a dialog that takes input does nothing to it or to what is under the pointer and the click after it is swallowed; Keyboard Shortcuts and Load Avatar close", () => {
  const o = boot(`
    const out = {}, dlg = app.el("dlg"), under = { closest: () => null, contains: () => false };
    app.el("menu").contains = () => false;
    const press = () => {
      const got = { stopped: 0, click: 0 };
      app.winFire("pointerdown", { target: under, button: 0, preventDefault() {}, stopImmediatePropagation() { got.stopped++; } });
      app.winFire("click", { target: under, button: 0, detail: 1, preventDefault() {}, stopImmediatePropagation() { got.click++; } });
      return got;
    };
    app.ev("numDialog")("Import project", [], { x: 10, y: 10 }, () => { out.ok = true; }, { onCancel: () => { out.cancelled = true; } });
    const g = press();
    out.input = [g.stopped > 0, g.click > 0, dlg.style.display];
    app.key("Escape");
    out.esc = [dlg.style.display, !!out.cancelled, !!out.ok];
    out.kinds = {};
    const keeps = () => app.ev("dlgKeeps")();
    app.ev("askText")("Name", "x", () => {}); out.kinds.text = keeps();
    app.ev("settingsDialog")({ x: 1, y: 1 }); out.kinds.settings = keeps();
    app.ev("printDialog")({ x: 1, y: 1 }); out.kinds.print = keeps();
    app.shortcutsDialog(); out.kinds.keys = keeps();
    app.ev("loadAvatar")(); out.kinds.avatar = keeps();
    return out;`);
  assert.deepStrictEqual(o.input, [true, true, "block"], "nothing happens");
  assert.deepStrictEqual(o.esc, ["none", true, false], "Esc is Cancel");
  assert.deepStrictEqual(o.kinds, { text: true, settings: true, print: true, keys: false, avatar: false });
});

test("r35 / 3: every dialog's buttons and its message stand beside the scrolling body, never in it", () => {
  const o = boot(`
    const out = {}, dlg = app.el("dlg");
    // where the footer opens, how many <div>s are open: 0 beside .db, more inside it
    const depth = () => { const h = dlg.innerHTML, cut = h.lastIndexOf('<div class="da"'), s = h.slice(0, cut); return (s.match(/<div[ >]/g) || []).length - (s.match(/<[/]div>/g) || []).length; };
    const at = { x: 10, y: 10 };
    app.ev("numDialog")("N", [{ k: "a", label: "A", val: 1 }], at, () => {}); out.num = depth();
    app.ev("numDialog")("N", [], at, () => {}, { check: () => "" }); out.check = depth();
    app.ev("askText")("T", "x", () => {}); out.text = depth();
    app.ev("groupToolsDialog")("2D"); out.tools = depth();
    app.ev("printDialog")(at); out.print = depth();
    app.ev("plotterDialog")(at); out.plotter = depth();
    app.ev("settingsDialog")(at); out.settings = depth();
    app.ev("snap2Dialog")(at); out.snap2 = depth();
    app.ev("snap3Dialog")(at); out.snap3 = depth();
    app.shortcutsDialog(); out.keys = depth();
    app.ev("loadAvatar")(at); out.avatar = depth();
    return out;`);
  for (const [name, d] of Object.entries(o)) assert.strictEqual(d, 0, name + ": the buttons are inside the body that scrolls");
});

test("r35 / 4: the import's report and every information box are read-only; the three boxes that had no Esc or no named button have them", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "pattern-drafter.js"), "utf8");
  // (Round r36, changed on purpose: a title is plain text, which askModal() escapes, so these two callers no longer escape the file's name)
  for (const title of ['"Imported " + fname', '"Nothing imported"', '"Not imported: " + fname', '"Grainlines not re-read"', '"Grainlines re-read"', '"Information"', "APP_TITLE", '"Only in the desktop app"',
    '"Send Feedback"', '"Autosave failed"', '"Saved by a newer version"', '"Render"', '"Garment Information"', '"File History"']) {
    const at = src.indexOf("askModal(" + title + ",");
    assert.ok(at >= 0, title + " is asked");
    const next = src.indexOf("askModal(", at + 9), call = src.slice(at, next < 0 ? undefined : Math.min(next, at + 2500));
    assert.ok(call.includes("readonly: true"), title + " is read-only");
  }
  // (Round r37, changed on purpose: the sentence is escaped where it goes into the box)
  const at = src.indexOf('askModal("Information", esc(made)'), line = src.slice(at, src.indexOf("\n", at));
  assert.ok(line.includes('n: "OK"') && line.includes("esc: true"), "Trace's Information: a named button and Esc");
  for (const start of ['askModal("Serial Port"', "function importMeshAs("]) {
    const k = src.indexOf(start);
    assert.ok(k >= 0, start);
    assert.ok(/n: "Cancel", esc: true/.test(src.slice(k, k + 1600)), start + ": Esc is Cancel");
  }
});

module.exports = T;
