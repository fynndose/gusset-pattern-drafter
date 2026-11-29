// Round r36: three faults found in r35. / 1: several files dropped at once, none left out without a word (each was read by itself and the last
// box took the others' places). The real page with real drops: scripts/smoke-browser.js (PDRAFT_SMOKE_ONLY=r36).
"use strict";
const assert = require("assert");
const { spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const MK = require("./zprj-make");

const T = [];
const test = (name, fn) => T.push({ name, fn });

function boot(script, opt) {
  const f = path.join(require("os").tmpdir(), "pdraft-r36-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".json");
  fs.writeFileSync(f, JSON.stringify({ blank: true, streams: true, ...(opt || {}), script }));
  let r;
  try { r = spawnSync(process.execPath, [path.join(__dirname, "boot-child.js"), "@" + f], { encoding: "utf8", timeout: 300000, maxBuffer: 1 << 28 }); } finally { fs.unlinkSync(f); }
  if (r.status !== 0) throw new Error("boot process failed: " + (r.error || r.stderr));
  const o = JSON.parse(r.stdout);
  assert.deepStrictEqual(o.errors, [], JSON.stringify(o.errors));
  return o;
}
const square = (name) => ({ name, annotation: name, points: [[0, 0], [200, 0], [200, 300], [0, 300]], lines: [0, 1, 2, 3].map(i => ({ start: i, end: (i + 1) % 4, sa: [0, 0] })) });
const dxf = (name) => Buffer.from(["0", "SECTION", "2", "BLOCKS", "0", "BLOCK", "2", name, "0", "POLYLINE", "8", "1", "66", "1", "70", "1",
  ...[[0, 0], [100, 0], [100, 200], [0, 200]].flatMap(([x, y]) => ["0", "VERTEX", "8", "1", "10", String(x), "20", String(y)]), "0", "SEQEND", "0", "ENDBLK", "0", "ENDSEC", "0", "EOF"].join("\n"));
const V37 = path.join(__dirname, "files", "v37"), GOLD = fs.readFileSync(path.join(V37, "2d.pdraft"));
const PLAIN = fs.readFileSync(path.join(__dirname, "files", "v11", "starter-history.pdraft"));
const file = (name, bytes) => ({ name, b64: Buffer.from(bytes).toString("base64") });
const three = (ext, make) => ["one", "two", "three"].map(n => file(n + ext, make(n)));
const KINDS = {
  pdraft: () => three(".pdraft", () => GOLD), json: () => three(".json", () => PLAIN), zip: () => three(".zip", () => MK.bundle("inner.pdraft", GOLD)),
  zprj: () => three(".zprj", (n) => MK.zprj([square(n)])), zpac: () => three(".zpac", (n) => MK.zpac([square(n)])),
};
/* drops `files` in the fake page. answer: the test's answer to a dialog (null: Cancel); body: what is done around the drop.
   read: the files read, dlg: each dialog, titles / texts: each box */
function drop(files, body, opt) {
  const o = boot(`return (async () => {
    const out = { read: [], dlg: [] }, FILES = ${JSON.stringify(files)};
    const bytes = (f) => Uint8Array.from(Buffer_(f.b64));
    function Buffer_(b64) { return Array.from(atob(b64), c => c.charCodeAt(0)); }
    app.ev("globalThis").FileReader = class {
      readAsArrayBuffer(f) { this.go(f, (b) => b.buffer); }
      readAsText(f) { this.go(f, (b) => new TextDecoder().decode(b)); }
      go(f, as) { out.read.push(f.name); setTimeout(() => { if (f.folder) return this.onerror(); this.result = as(bytes(f)); this.onload(); }, 0); }
    };
    let cancel = false, dialogs = true;
    const answer = (title, fields, opts) => {
      out.dlg.push({ title, hint: opts.hint || "", checks: (opts.checks || []).map(c => c.k) });
      if (cancel) return null;
      const v = { scale: 1, angle: 0 };
      for (const c of opts.checks || []) v[c.k] = c.val;
      return v;
    };
    app.answer = answer;
    app.modalAnswer = (title) => (title === "Unsaved changes" ? "discard" : "ok");
    const until = (cond, what) => app.wait(() => { app.runTimers(); return cond(); }, what);
    const go = () => app.ev("dropFiles")(FILES);
    const over = () => until(() => !app.ev("DROP.busy") && !app.ev("DROP.queue.length"), "the drop to end");
    ${body || "go(); await over();"}
    out.names = S.pieces.map(p => p.name); out.steps = S.un.map(x => x.n);
    return out; })();`, opt);
  return { ...o.result, modals: o.modals.filter(m => m.title !== "Keep a History?"), toasts: o.toasts };
}

test("r36 / 1: three of each project kind dropped (.pdraft, .json, .zip, .zprj, .zpac): the first in the order dropped is opened, the others are not even read, and one box names all three", () => {
  for (const [kind, make] of Object.entries(KINDS)) {
    const files = make(), o = drop(files);
    assert.deepStrictEqual(o.read, [files[0].name], kind + ": only the first is read");
    assert.ok(o.names.length > 0, kind + ": opened");
    assert.deepStrictEqual(o.modals.map(m => m.title), ["Dropped Files"], kind + ": one box");
    const t = o.modals[0].text;
    assert.ok(t.includes("Only one project can be opened at a time. Opened: <b>" + files[0].name + "</b>. Not opened: " + files[1].name + ", " + files[2].name + "."), kind + ": " + t);
    for (const f of files) assert.ok(t.includes("<li><b>" + f.name + "</b>: "), kind + ": " + f.name + " is listed");
  }
  assert.deepStrictEqual(drop(KINDS.zprj()).names, ["one"], "the first, not the last or the one read quickest");
});

test("r36 / 1: three .dxf dropped: one box whose settings are all three's, all imported beside each other, a step each, one summary naming each", () => {
  const files = three(".dxf", (n) => dxf(n)), o = drop(files);
  assert.deepStrictEqual(o.names, ["one", "two", "three"]);
  assert.deepStrictEqual(o.steps, ["Import DXF", "Import DXF", "Import DXF"]);
  assert.strictEqual(o.dlg.length, 1, "one box");
  for (const f of files) assert.ok(o.dlg[0].hint.includes(f.name), "the box names " + f.name);
  assert.deepStrictEqual(o.modals.map(m => m.title), ["Imported DXF Files"]);
  assert.ok(o.modals[0].text.includes("Imported 3 of 3 DXF files."));
  for (const f of files) assert.ok(o.modals[0].text.includes("<li><b>" + f.name + "</b>: 1 pattern imported</li>"), f.name);
});

test("r36 / 1: three files of no known kind, and a mixed drop: each file listed with what was done; the project is taken first, then the DXF added to it (no Append to untick)", () => {
  const none = three(".txt", () => Buffer.from("hello")), a = drop(none);
  assert.deepStrictEqual([a.read, a.names], [[], []]);
  assert.strictEqual(a.modals.length, 1);
  for (const f of none) assert.ok(a.modals[0].text.includes("<li><b>" + f.name + "</b>: not opened: not a pattern file"), f.name);
  const mixed = [file("a.dxf", dxf("fromdxf")), file("notes.txt", "hello"), file("main.zprj", MK.zprj([square("main")])), file("other.pdraft", GOLD)];
  const m = drop(mixed);
  assert.deepStrictEqual(m.names, ["main", "fromdxf"]);
  assert.ok(!m.dlg[1].checks.includes("append"), "the DXF can't take the project's place");
  const t = m.modals[0].text;
  assert.strictEqual(m.modals.length, 1, "one summary, the project's report in it");
  for (const want of ["a.dxf</b>: 1 pattern imported", "notes.txt</b>: not opened: not a pattern file", "main.zprj</b>: opened: 1 pattern", "other.pdraft</b>: not opened: only one project at a time", "The report of main.zprj"]) assert.ok(t.includes(want), want + " in " + t);
});

test("r36 / 1: a project that can't be read: the next is opened; Cancel: the others are not tried; a folder and a broken DXF are listed, the good ones imported", () => {
  const bad = [file("broken.pdraft", "not a pattern"), file("good.zprj", MK.zprj([square("good")])), file("last.zprj", MK.zprj([square("last")]))];
  const a = drop(bad);
  assert.deepStrictEqual(a.names, ["good"]);
  assert.ok(a.modals[0].text.includes("Opened: <b>good.zprj</b>") && a.modals[0].text.includes("broken.pdraft</b>: could not be opened"), a.modals[0].text);
  const c = drop(KINDS.zprj(), "cancel = true; go(); await over();");
  assert.deepStrictEqual([c.names, c.read], [[], ["one.zprj"]]);
  const t = c.modals[0].text;
  assert.ok(t.includes("Opened: <b>none</b>") && t.includes("one.zprj</b>: not opened: cancelled") && t.includes("three.zprj</b>: not opened"), t);
  const d = drop([{ ...file("folder.dxf", ""), folder: true }, file("empty.dxf", "not a dxf"), file("good.dxf", dxf("good"))]);
  assert.deepStrictEqual(d.names, ["good"]);
  for (const want of ["Imported 1 of 3 DXF files", "folder.dxf</b>: could not be read", "empty.dxf</b>: ", "good.dxf</b>: 1 pattern imported"]) assert.ok(d.modals[0].text.includes(want), want);
});

test("r36 / 1: a drop waits for an input dialog that is open, and a second drop for the first; neither takes the other's place", () => {
  const o = drop([file("first.zprj", MK.zprj([square("first")])), file("second.zprj", MK.zprj([square("second")]))], `
    app.answer = null;
    app.ev("numDialog")("Settings of mine", [], { x: 1, y: 1 }, () => {});
    app.ev("dropFiles")([FILES[0]]); app.ev("dropFiles")([FILES[1]]);
    app.runTimers();
    out.waits = [out.read.slice(), app.el("dlg").innerHTML.includes("Settings of mine")];
    app.answer = answer;
    app.ev("hideDlg")();
    await over();`);
  assert.deepStrictEqual(o.waits, [[], true], "nothing read, the dialog still there");
  assert.deepStrictEqual(o.names, ["first", "second"], "both, in the order dropped");
  assert.ok(o.toasts.some(t => /waiting until what is open is finished/.test(t)), "said");
});

test("r36 / 1: a drop always ends: its box closed by something else counts as cancelled, and Save of unsaved work cancelled too", () => {
  const o = drop([file("a.dxf", dxf("a")), file("b.dxf", dxf("b"))], `
    app.answer = null;
    go();
    await until(() => app.el("dlg").style.display === "block", "the box");
    app.ev("hideDlg")();
    await over();`);
  assert.deepStrictEqual(o.names, []);
  assert.ok(o.modals[0].text.includes("a.dxf</b>: not imported: cancelled") && o.modals[0].text.includes("b.dxf</b>: not imported: cancelled"));
  const s = drop(KINDS.pdraft(), `
    app.modalAnswer = (title) => (title === "Unsaved changes" ? "save" : "ok");
    app.desk.dialog = null;
    S.pieces.push(app.mkPiece("Mine", app.mkShape([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], true)));
    app.ev("push")("Draw"); app.commit(); S.dirty = true;
    go(); await over();`, { desktop: true });
  assert.deepStrictEqual(s.names, ["Mine"], "the work is still open");
  assert.ok(s.modals[s.modals.length - 1].text.includes("one.pdraft</b>: not opened: cancelled"), JSON.stringify(s.modals));
});

test("r36 / 1: the summary comes back after a box that took its place, and stays closed when code closes it", () => {
  const o = drop(three(".txt", () => "hello"), `
    app.modalAnswer = () => undefined;                       // every box stays up until it is answered
    const title = () => { const m = app.ev("modalNow"); return m ? m.title : null; };
    go();
    await until(() => title() === "Dropped Files", "the summary");
    app.ev("askModal")("Another", "x", [{ k: "ok", n: "OK", primary: true, esc: true, f: () => {} }]);
    out.over = title();
    app.modalPick("ok"); app.runTimers();
    out.back = title();
    app.ev("closeModal")(); app.runTimers();
    out.closed = title();`);
  assert.deepStrictEqual([o.over, o.back, o.closed], ["Another", "Dropped Files", null]);
});

/* Settings with two shortcut fields to click. keys: what is pressed and clicked */
function recorder(body) {
  const o = boot(`
    const fields = [{ dataset: {}, textContent: "" }, { dataset: {}, textContent: "" }], dlg = app.el("dlg");
    const rows = app.keyTable().filter(r => r.k && app.ev("keyEditable")(r));
    fields.forEach((f, i) => { f.dataset.key = app.ev("keyPrefId")(rows[i]); f.textContent = "key " + i; });
    dlg.querySelectorAll = (sel) => (sel === "[data-key]" ? fields : []);
    app.settingsDialog({ x: 10, y: 10 });
    const up = () => dlg.style.display === "block", keys = () => Object.keys((S.prefs && S.prefs.keys) || {}).length;
    ${body}`);
  return o.result;
}

test("r36 / 2: Esc while a shortcut records only ends that: Settings stays, the key is kept; the next Esc, with nothing recording, closes Settings as before", () => {
  const o = recorder(`
    fields[0].onclick();
    const out = { rec: fields[0].textContent };
    app.key("Escape");
    out.first = [up(), fields[0].textContent, keys()];
    app.key("Escape");
    out.second = [up(), keys()];
    return out;`);
  assert.strictEqual(o.rec, "Press a key…");
  assert.deepStrictEqual(o.first, [true, "key 0", 0], "recording left, the old key kept, Settings open");
  assert.deepStrictEqual(o.second, [false, 0], "Settings closed");
});

test("r36 / 2: a held Esc goes no further than the recorder; one field records at a time; Cancel ends it, so a key pressed later changes no shortcut", () => {
  const o = recorder(`
    const out = {};
    fields[0].onclick();
    app.key("Escape"); app.key("Escape", { repeat: true });
    out.held = up();
    fields[0].onclick(); fields[1].onclick();
    out.one = [fields[0].textContent, fields[1].textContent];
    app.ev("hideDlg")();
    out.closed = [fields[1].textContent, !!app.ev("keyRec")];
    app.key("9", { ctrlKey: true, shiftKey: true, altKey: true });
    out.keys = keys();
    return out;`);
  assert.deepStrictEqual(o, { held: true, one: ["key 0", "Press a key…"], closed: ["key 1", false], keys: 0 });
});

const ODD = "A & B <test>.zprj", ODD_HTML = "A &amp; B &lt;test&gt;.zprj";

test("r36 / 3: 'A & B <test>.zprj' imported: the summary's title is the name itself (it was escaped twice), and so are Not imported's", () => {
  const o = drop([file(ODD, MK.zprj([square("A")]))]);
  assert.deepStrictEqual(o.modals.map(m => m.title), ["Imported " + ODD]);
  const r = boot(`app.modalAnswer = () => "ok"; app.ev("zprjRefused")(${JSON.stringify(ODD)}, { code: "encrypted" });`);
  assert.deepStrictEqual(r.modals.map(m => m.title), ["Not imported: " + ODD]);
  const many = drop([file(ODD, MK.zprj([square("A")])), file("C & D.zprj", MK.zprj([square("C")]))]).modals[0].text;
  assert.ok(many.includes(ODD_HTML) && many.includes("C &amp; D.zprj") && !many.includes("&amp;amp;"), "the drop's summary: once, as HTML");
});

test("r36 / 3: every box's title is plain text escaped once where it is drawn, and no caller escapes one; Open Garment's file name is text too", () => {
  const o = boot(`
    const dlg = app.el("dlg"), at = { x: 10, y: 10 }, name = ${JSON.stringify(ODD)}, out = {};
    app.ev("numDialog")("Open " + name, [], at, () => {}); out.num = dlg.innerHTML;
    app.ev("askText")("Open " + name, "", () => {}); out.text = dlg.innerHTML;
    app.ev("openGarmentDialog")(name, { pieces: [] }); out.garment = dlg.innerHTML;
    app.modalAnswer = () => undefined;
    app.ev("askModal")("Open " + name, "x", [{ k: "ok", n: "OK", esc: true, f: () => {} }]);
    out.modal = app.ev("modalNow").host.children[0].innerHTML;
    return out;`).result;
  for (const [k, html] of Object.entries(o)) assert.ok(html.includes(ODD_HTML) && !html.includes("<test>") && !html.includes("&amp;amp;"), k + ": " + html.slice(0, 220));
  const src = fs.readFileSync(path.join(__dirname, "..", "pattern-drafter.js"), "utf8"), bad = [];
  // the first argument of every askModal(), numDialog() and askText()
  for (const m of src.matchAll(/(?:askModal|numDialog|askText)[(]/g)) {
    let d = 0, q = "", j = m.index + m[0].length;
    const from = j;
    for (; j < src.length; j++) {
      const c = src[j];
      if (q) { if (c === "\\") j++; else if (c === q || c === "\n") q = ""; continue; }
      if (c === "\x22" || c === "'") q = c;
      else if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) { if (!d) break; d--; }
      else if ((c === "," && !d) || c === "\n") break;
    }
    const arg = src.slice(from, j);
    if (/(^|[^A-Za-z])esc[(]/.test(arg)) bad.push(arg);
  }
  assert.deepStrictEqual(bad, [], "a title escaped by its caller shows &amp;");
});

module.exports = T;
