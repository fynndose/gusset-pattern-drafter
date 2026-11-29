// Round r38: several files opened from outside the window (dropped on the program's icon, "Open with" with several, a second launch while
// it runs) are taken as several files dropped on the window are (Round r36): where only the first was taken, without a word.
// The shell's rule (desktop/guard.js) and the page's side (handedOver()); the real app: desktop/smoke.js, "(r38)".
"use strict";
const assert = require("assert");
const { spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");
const MK = require("./zprj-make");
const GUARD = require("../../desktop/guard.js");

const T = [];
const test = (name, fn) => T.push({ name, fn });

function boot(script, opt) {
  const f = path.join(os.tmpdir(), "pdraft-r38-" + process.pid + "-" + Math.random().toString(36).slice(2) + ".json");
  fs.writeFileSync(f, JSON.stringify({ blank: true, streams: true, desktop: true, ...(opt || {}), script }));
  let r;
  try { r = spawnSync(process.execPath, [path.join(__dirname, "boot-child.js"), "@" + f], { encoding: "utf8", timeout: 300000, maxBuffer: 1 << 28 }); } finally { fs.unlinkSync(f); }
  if (r.status !== 0) throw new Error("boot process failed: " + (r.error || r.stderr));
  const o = JSON.parse(r.stdout);
  assert.deepStrictEqual(o.errors, [], JSON.stringify(o.errors));
  return o;
}
const square = (name) => ({ name, annotation: name, points: [[0, 0], [200, 0], [200, 300], [0, 300]], lines: [0, 1, 2, 3].map(i => ({ start: i, end: (i + 1) % 4, sa: [0, 0] })) });
const dxf = (name) => ["0", "SECTION", "2", "BLOCKS", "0", "BLOCK", "2", name, "0", "POLYLINE", "8", "1", "66", "1", "70", "1",
  ...[[0, 0], [100, 0], [100, 200], [0, 200]].flatMap(([x, y]) => ["0", "VERTEX", "8", "1", "10", String(x), "20", String(y)]), "0", "SEQEND", "0", "ENDBLK", "0", "ENDSEC", "0", "EOF"].join("\n");
const GOLD = fs.readFileSync(path.join(__dirname, "files", "v37", "2d.pdraft"));
const DIR = path.join(os.tmpdir(), "r38-patterns");
const at = (name) => path.join(DIR, name);
// a file as the shell hands it over: read (bytes or text, with its path), or named with why it was not
const bin = (name, bytes) => ({ path: at(name), name, b64: Buffer.from(bytes).toString("base64") });
const txt = (name, text) => ({ path: at(name), name, text });
const not = (name, failed) => ({ name, failed });

/* hands `items` to the page as the shell does (its onOpenFile callback), waits for the drop to end */
function hand(items, body) {
  const o = boot(`return (async () => {
    const out = { dlg: [] }, ITEMS = ${JSON.stringify(items)};
    const handed = ITEMS.map(g => g.b64 ? { path: g.path, name: g.name, data: Uint8Array.from(Array.from(atob(g.b64), c => c.charCodeAt(0))) } : g);
    app.answer = (title, fields, opts) => { out.dlg.push({ title, hint: opts.hint || "" }); const v = { scale: 1, angle: 0 }; for (const c of opts.checks || []) v[c.k] = c.val; return v; };
    app.modalAnswer = (title) => (title === "Unsaved changes" ? "discard" : "ok");
    const until = (cond, what) => app.wait(() => { app.runTimers(); return cond(); }, what);
    const over = () => until(() => !app.ev("DROP.busy") && !app.ev("DROP.queue.length"), "the hand-over to end");
    const give = (f) => app.desk.onFile(f);
    ${body || "give(handed); await over();"}
    out.names = S.pieces.map(p => p.name); out.title = app.title(); out.steps = S.un.map(x => x.n);
    return out; })();`);
  return { ...o.result, modals: o.modals.filter(m => m.title !== "Keep a History?"), toasts: o.toasts };
}

test("r38 / 1 the shell's rule: every file of a command line in order, each once; switches, the file -r takes, folders and missing files are not; a relative path is the launch's own", () => {
  const here = new Set([at("a.pdraft"), at("b.dxf"), at("c.dxf"), at("notes.txt"), path.join(os.tmpdir(), "pw", "loader.js")]);
  const isFile = (p) => here.has(p);
  const argv = ["Gusset.exe", "-r", path.join(os.tmpdir(), "pw", "loader.js"), "--inspect=0", os.tmpdir(), at("a.pdraft"), "b.dxf", at("a.pdraft"),
    "--some-flag", at("gone.pdraft"), at("c.dxf"), at("notes.txt"), "", "x\0y.pdraft"];
  assert.deepStrictEqual(GUARD.handedFiles(argv, isFile, DIR), [at("a.pdraft"), at("b.dxf"), at("c.dxf"), at("notes.txt")]);
  assert.deepStrictEqual(GUARD.handedFiles(["Gusset.exe"], isFile, DIR), [], "a launch with no file hands over nothing");
  assert.deepStrictEqual(GUARD.handedFiles(["Gusset.exe", "--flag"], isFile, DIR), []);
  // run from source the first argument that is no switch is the app Electron runs, even a script that exists (`electron smoke.js`)
  here.add(at("smoke.js"));
  assert.deepStrictEqual(GUARD.handedFiles(["electron.exe", at("smoke.js"), "--flag", at("a.pdraft")], isFile, DIR, true), [at("a.pdraft")]);
  assert.deepStrictEqual(GUARD.handedFiles(["electron.exe", "-r", path.join(os.tmpdir(), "pw", "loader.js"), os.tmpdir(), at("b.dxf")], isFile, DIR, true), [at("b.dxf")], "a check's loader and the app's folder");
  assert.deepStrictEqual(GUARD.handedFiles(["Gusset.exe", at("smoke.js")], isFile, DIR, false), [at("smoke.js")], "a built app has no such first argument");
});

test("r38 / 1 the shell's plan: a pattern, project or DXF is read; another kind is named with the drop's words; past HANDED_MAX each is named and not read", () => {
  const plan = GUARD.handedPlan([at("a.pdraft"), at("b.DXF"), at("c.zprj"), at("d.zpac"), at("e.json"), at("notes.txt")]);
  assert.deepStrictEqual(plan.map(x => [x.name, x.why || ""]), [["a.pdraft", ""], ["b.DXF", ""], ["c.zprj", ""], ["d.zpac", ""], ["e.json", ""],
    ["notes.txt", "not opened: not a pattern file (.pdraft), a project file (.zprj, .zpac) or a DXF"]]);
  const many = GUARD.handedPlan(Array.from({ length: GUARD.HANDED_MAX + 2 }, (_, k) => at("f" + k + ".dxf")));
  assert.strictEqual(many.filter(x => !x.why).length, GUARD.HANDED_MAX);
  assert.deepStrictEqual(many.slice(-2).map(x => x.why), Array(2).fill("not opened: more than " + GUARD.HANDED_MAX + " files at once"));
});

test("r38 / 2 three projects and three DXF handed over at once: the first project opened with its path (Save writes to it), every DXF imported into it with one box, one summary naming all six", () => {
  const items = [bin("one.pdraft", GOLD), bin("two.zprj", MK.zprj([square("two")])), bin("three.pdraft", GOLD), txt("a.dxf", dxf("fromA")), txt("b.dxf", dxf("fromB")), txt("c.dxf", dxf("fromC"))];
  const o = hand(items);
  assert.ok(/^one\.pdraft/.test(o.title), "the document is one.pdraft's file: " + o.title);
  for (const n of ["fromA", "fromB", "fromC"]) assert.ok(o.names.includes(n), n + " imported: " + o.names);
  assert.strictEqual(o.dlg.length, 1, "one box for the three DXF");
  assert.deepStrictEqual(o.modals.map(m => m.title), ["Dropped Files"], "one summary");
  const t = o.modals[0].text;
  assert.ok(t.includes("Only one project can be opened at a time. Opened: <b>one.pdraft</b>. Not opened: two.zprj, three.pdraft."), t);
  assert.ok(t.includes("Imported 3 of 3 DXF files."), t);
  for (const it of items) assert.ok(t.includes("<li><b>" + it.name + "</b>: "), it.name + " named");
});

test("r38 / 2 files the shell could not read or would not open are named in the summary, the rest opened; one such file alone is a line, not a box", () => {
  const o = hand([not("notes.txt", "not opened: not a pattern file (.pdraft), a project file (.zprj, .zpac) or a DXF"), not("gone.pdraft", "could not be read (ENOENT)"), txt("a.dxf", dxf("fromA"))]);
  assert.deepStrictEqual(o.modals.map(m => m.title), ["Dropped Files"]);
  for (const want of ["notes.txt</b>: not opened: not a pattern file", "gone.pdraft</b>: could not be read (ENOENT)", "a.dxf</b>: 1 pattern imported"]) assert.ok(o.modals[0].text.includes(want), want);
  assert.ok(o.names.includes("fromA"));
  const one = hand([not("notes.txt", "not opened: not a pattern file (.pdraft), a project file (.zprj, .zpac) or a DXF")]);
  assert.deepStrictEqual(one.modals, []);
  assert.ok(one.toasts.some(t => /^Not opened: notes\.txt: not a pattern file/.test(t)), JSON.stringify(one.toasts));
});

test("r38 / 2 one file handed over opens as it always did (File ▸ Open's way, its path the document's); a second hand-over while the first runs waits for it", () => {
  const one = hand([bin("one.pdraft", GOLD)]);
  assert.deepStrictEqual(one.modals, [], "no summary for one file");
  assert.ok(/^one\.pdraft/.test(one.title), one.title);
  const two = hand([txt("a.dxf", dxf("fromA")), txt("b.dxf", dxf("fromB"))], `give([handed[0], handed[1]]); give([${JSON.stringify(txt("c.dxf", dxf("fromC")))}, ${JSON.stringify(txt("d.dxf", dxf("fromD")))}]); await over();`);
  for (const n of ["fromA", "fromB", "fromC", "fromD"]) assert.ok(two.names.includes(n), n + ": " + two.names);
  assert.deepStrictEqual(two.modals.map(m => m.title), ["Imported DXF Files", "Imported DXF Files"], "each hand-over its own summary, one after the other");
});

module.exports = T;
