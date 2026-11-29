// (Round r37) What the shell lets the page ask for. The page is not trusted with the disk: whatever it passes is checked here, and the
// paths it may name are only those a person picked (kept in main.js, never taken from the page). Pure functions: no Electron.
"use strict";
const path = require("path");
const { fileURLToPath } = require("url");

/* ---- a message's arguments: every channel names the kind of each, and nothing more may come ----
   s a short text (a name, a path, an id) · t a text of any length · d text or bytes · b bytes · n a number · v a stored value
   a trailing ? may be left out (or null) */
const SHORT = 4096;
const bytes = (v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v);
const IS = {
  s: (v) => typeof v === "string" && v.length <= SHORT && !v.includes("\0"),
  t: (v) => typeof v === "string",
  d: (v) => typeof v === "string" || bytes(v),
  b: bytes,
  n: (v) => typeof v === "number" && Number.isFinite(v),
  v: (v) => v === null || ["string", "number", "boolean"].includes(typeof v),
};
// "" when the arguments are as the kinds say, else what is wrong
function badArgs(kinds, args) {
  const list = kinds ? kinds.split(" ") : [];
  if (args.length > list.length) return "too many arguments";
  for (let i = 0; i < list.length; i++) {
    const may = list[i].endsWith("?"), v = args[i];
    if (may && (v === undefined || v === null)) continue;
    if (!IS[list[i].replace("?", "")](v)) return "argument " + (i + 1) + " is of the wrong kind";
  }
  return "";
}
// text stays text, bytes become a Buffer of exactly those bytes
function dataOf(v) {
  if (typeof v === "string") return v;
  return ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Buffer.from(v);
}

/* ---- names ---- */
// what a save dialog may be offered as a kind of file: what the program writes
const WRITES = new Set(["pdraft", "json", "dxf", "svg", "png", "jpg", "jpeg", "webp", "gif", "webm", "pdf", "html", "xml", "txt", "plt", "obj", "fbx", "usda", "glb", "gltf", "zip"]);
// what Save in the render's own folder may write without asking
const RENDERS = new Set(["png", "jpg", "jpeg", "svg", "zip", "gif", "webm"]);
// never written, whatever a dialog returned: a file the system would run
const RUNS = new Set(("exe com scr pif bat cmd ps1 psm1 vbs vbe js jse wsf wsh hta msi msp msc lnk url reg dll sys cpl jar sh bash zsh command desktop app " +
  "appimage appref-ms settingcontent-ms scf inf gadget application chm library-ms search-ms website webloc action workflow pkg py pyw").split(" "));
const lastPart = (p) => String(p).split(/[\\/]/).pop();
const extOf = (p) => { const m = /\.([^.]+)$/.exec(lastPart(p).replace(/[. ]+$/, "")); return m ? m[1].toLowerCase() : ""; };
function runnable(file, platform) {
  const name = lastPart(file);
  if ((platform || process.platform) === "win32" && name.includes(":")) return true;      // (a stream's name hides the kind of file)
  return RUNS.has(extOf(file));
}
// a name from the page as a dialog may show it: no folder in it, and a kind the program writes
function safeName(v, fallback) {
  const name = lastPart(v || "").replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "").slice(-180) || fallback;
  return WRITES.has(extOf(name)) ? name : name.replace(/\.[^.]*$/, "") + ".bin";
}
// where Save As may start: a path from the page keeps its folder only if the shell already knows that folder (a picked or recent file's)
function saveStart(v, known) {
  const base = safeName(v, "pattern.pdraft"), name = extOf(base) === "pdraft" ? base : base.replace(/\.[^.]*$/, "") + ".pdraft";
  const dir = path.dirname(String(v || ""));
  for (const f of known) if (path.dirname(f) === dir) return path.join(path.dirname(f), name);
  return name;
}

/* ---- addresses ---- */
function fileOf(url) {
  try { const u = new URL(url); if (u.protocol !== "file:") return null; u.search = ""; u.hash = ""; return fileURLToPath(u); } catch (e) { return null; }
}
const sameFile = (a, b) => !!a && !!b && path.relative(a, b) === "";
function inside(dir, file) {
  if (!file) return false;
  const rel = path.relative(dir, file);
  return !!rel && rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel);
}
// a request of the page's window: its own files, and what is in the page's own memory. Nothing from a network or a share
function pageMay(url, dir, devTools) {
  if (/^(blob:|data:)/i.test(url) || url === "about:blank" || url === "about:srcdoc") return true;
  if (devTools && /^devtools:/i.test(url)) return true;
  return inside(dir, fileOf(url));
}
// a window the page asked for: only the program's own site, in the system's browser; null for anything else
function outsideLink(url, configured) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    for (const c of configured) { if (!/^https:\/\//i.test(c || "")) continue; if (new URL(c).origin === u.origin) return u.href; }
  } catch (e) { return null; }
  return null;
}

/* ---- files the system hands to the app (Round r38) ----
   A double-click, "Open with", files dropped on the program's icon, a second launch while it runs: every file on that command line,
   in order, each once. A switch is not a file, nor is the file a switch takes (Electron's and Node's -r / --require: a check's loader),
   nor a folder. Run from source (fromSource: Electron's process.defaultApp), the first argument that is no switch is the app Electron
   runs (`electron .`, `electron smoke.js`), never a handed file. A relative path is the launching process's: resolved against its
   folder. isFile(p): true for a file that exists. What the system hands over counts as picked by the person (main.js: remember()). */
const OPENS = new Set(["pdraft", "json", "dxf", "zprj", "zpac"]);
const HANDED_MAX = 50;
function handedFiles(argv, isFile, cwd, fromSource) {
  const out = [];
  let app = !!fromSource;
  for (let i = 1; i < (argv || []).length; i++) {
    const a = argv[i];
    if (typeof a !== "string" || !a || a.includes("\0")) continue;
    if (a.startsWith("-")) { if (a === "-r" || a === "--require") i++; continue; }
    if (app) { app = false; continue; }
    const p = path.resolve(cwd || process.cwd(), a);
    if (!out.some(b => sameFile(b, p)) && isFile(p)) out.push(p);
  }
  return out;
}
// what becomes of each: opened (no `why`), or why not, in the words the page's summary uses for a dropped file
function handedPlan(files) {
  return files.map((p, k) => {
    const name = lastPart(p);
    if (k >= HANDED_MAX) return { path: p, name, why: "not opened: more than " + HANDED_MAX + " files at once" };
    if (!OPENS.has(extOf(p))) return { path: p, name, why: "not opened: not a pattern file (.pdraft), a project file (.zprj, .zpac) or a DXF" };
    return { path: p, name };
  });
}

module.exports = { badArgs, dataOf, WRITES, RENDERS, extOf, runnable, safeName, saveStart, fileOf, sameFile, inside, pageMay, outsideLink, handedFiles, handedPlan, HANDED_MAX };
