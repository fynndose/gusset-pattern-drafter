// Desktop shell for Gusset. It loads the same page the browser
// version uses (drafter/pattern-drafter.html) and gives it, through
// preload.js, what a browser can't: files saved in place, an autosave file,
// a recent-files list, printing through the system dialog at 100 %, exports
// written where the user chooses (a PDF made by the shell itself), the
// clipboard, and the feedback link.
"use strict";
const { app, BrowserWindow, Menu, dialog, ipcMain, clipboard, shell, session } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
// (Round r24) PDRAFT_STARTUP_LOG=<file>: the moments of the start, in ms since the process began, written there once the page
// has loaded (scripts/startup-time.js reads them). Nothing is kept or written without it
const START_LOG = process.env.PDRAFT_STARTUP_LOG || "", T0 = { main: performance.now() };
const mark = (n) => { if (START_LOG && T0[n] == null) T0[n] = Math.round(performance.now()); };
// (Round r32) written again at each later moment (the page loaded, shown, ready); origin: the process's start, epoch ms
const startLog = () => { if (START_LOG) try { fs.writeFileSync(START_LOG, JSON.stringify({ ...T0, origin: Math.round(performance.timeOrigin), version: app.getVersion(), exe: process.execPath })); } catch (e) {} };

// (Round r24 follow-up) the program's name in full: the windows' titles, and the product name the real app has (productName)
const APP_NAME = "Gusset – Pattern Drafter";
// (Round r24 follow-up) The data folder is pinned by a name of its own, package.json's "dataFolder" ("Gusset"): %APPDATA%\Gusset
// on Windows, ~/Library/Application Support/Gusset on a Mac, ~/.config/Gusset on Linux, whatever productName and appId are
// (Electron would name it after productName, which is the name in full since this round). The update test's builds have one of
// their own name (build.js, PDRAFT_BUILD_NAME). PDRAFT_APP_DATA: a folder inside the system's temp folder standing in for the
// system's app-data folder, so that a check can start the app as a user does and see which folder it takes and what it finds
// there (scripts/data-folder-test.js); a folder anywhere else is refused and the app does not start.
const PKG = (() => { try { return require("./package.json"); } catch (e) { return {}; } })();
const DATA_FOLDER = String(PKG.dataFolder || app.getName());
const APPDATA = process.env.PDRAFT_APP_DATA ? path.resolve(process.env.PDRAFT_APP_DATA) : app.getPath("appData");
if (process.env.PDRAFT_APP_DATA) {
  // a folder not there yet is judged by what its nearest existing parent really is (the temp folder's path often holds a link)
  const real = (p) => { try { return fs.realpathSync.native(p); } catch (e) { const up = path.dirname(p); return up === p ? p : path.join(real(up), path.basename(p)); } }, low = (p) => process.platform === "win32" ? p.toLowerCase() : p;
  const rel = path.relative(low(real(os.tmpdir())), low(real(APPDATA)));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) { console.error("PDRAFT_APP_DATA must be a folder inside " + os.tmpdir() + ", not " + APPDATA); process.exit(2); }
  app.setPath("appData", APPDATA);
}
// (Round desk-2) PDRAFT_USER_DATA: a data folder for this run instead of the app's own, set before anything reads it. Every
// check that starts the app passes a fresh one (desktop/test-data.js), so none ever touches the user's; the one-window lock
// (below) is kept in the data folder, so such a run does not hand over to, or stop for, an app the user has open.
if (process.env.PDRAFT_USER_DATA) app.setPath("userData", path.resolve(process.env.PDRAFT_USER_DATA));
else app.setPath("userData", path.join(APPDATA, DATA_FOLDER));
const PAGE = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "drafter", "pattern-drafter.html");
const SPLASH = path.join(path.dirname(PAGE), "splash.html");
// the data folder (pinned above): %APPDATA%\Gusset on Windows, ~/Library/Application Support/Gusset on a Mac, ~/.config/Gusset on Linux
const DATA = app.getPath("userData");
// (Round rename-1) the folder the program kept its data in under its old name, whose settings, recent files and autosaves are
// copied over once (desktop/migrate.js; the old folder is only read). PDRAFT_OLD_USER_DATA stands in for it in a check; a
// check that gives PDRAFT_USER_DATA and not this one brings nothing over, so no check ever looks into the user's own
const MIGRATE = require("./migrate.js");
// (Round r24) and an app built under another name (the update check's own test builds, whose data folder is theirs) never looks into it either
const OLD_DATA = process.env.PDRAFT_OLD_USER_DATA ? path.resolve(process.env.PDRAFT_OLD_USER_DATA)
  : process.env.PDRAFT_USER_DATA || DATA_FOLDER !== "Gusset" ? null : path.join(APPDATA, MIGRATE.OLD_NAME);
const RECENT = path.join(DATA, "recent.json");
const MAC = process.platform === "darwin";
// pattern files are .pdraft (since version 12 a ZIP container, before that JSON text); the .json files of earlier versions still open;
// a DXF goes to the DXF import and a project file (.zprj, .zpac) to the project import
const FILTERS = [{ name: "Pattern files", extensions: ["pdraft", "json", "dxf", "zprj", "zpac", "zip"] },{ name: "All files", extensions: ["*"] }];
const BINARY = /\.(zprj|zpac)$/i;
let win = null;

/* ---- the build: version, date, commit ----
   The version and the feedback link are the page's own (drafter/config.js, one place for both); the build date and the
   commit are written into the packed package.json by build.js (extraMetadata). Run from source they are not there. */
const META = (() => { try { return require("./package.json"); } catch (e) { return {}; } })();
const CONFIG = (() => {
  let text = "";
  try { text = fs.readFileSync(path.join(path.dirname(PAGE), "config.js"), "utf8"); } catch (e) {}
  const get = (k) => { const m = new RegExp(k + ':\\s*"([^"]*)"').exec(text); return m ? m[1] : ""; };
  return { version: get("version") || META.version || "", feedbackUrl: get("feedbackUrl"), downloadUrl: get("downloadUrl") };
})();
// the system, for a bug report: "Windows 11 (10.0.26200)", "macOS 15.5", "Linux 6.8.0-1017-azure"
function systemName() {
  const r = os.release(), build = +(r.split(".")[2] || 0);
  if (process.platform === "win32") return (build >= 22000 ? "Windows 11" : /^10\./.test(r) ? "Windows 10" : "Windows") + " (" + r + ")";
  if (MAC) return "macOS " + (process.getSystemVersion ? process.getSystemVersion() : r);
  return os.type() + " " + r;
}
const INFO = {
  version: CONFIG.version, build: META.buildDate || "", commit: META.buildCommit || "", packaged: app.isPackaged,
  os: systemName(), arch: process.arch, electron: process.versions.electron, chrome: process.versions.chrome,
};
// the title bar says it is a test version, after whatever the page calls itself; never the version itself (Round r24: that is
// in Help ▸ About, the bug report and the feedback text only)
// (Round r24 follow-up) a test version says so in brackets, as one more dash after the name's own would read badly
const TITLE_TAIL = /beta|alpha|rc/i.test(CONFIG.version) ? " (Beta)" : "";

// written beside the target first, so a crash mid-write can't leave half a file (text, or a pattern file's bytes)
// (Round r37) under a name of its own that must be new: never through a file or a link that happens to be called so
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + require("crypto").randomBytes(6).toString("hex") + ".tmp";
  try { fs.writeFileSync(tmp, text, { flag: "wx" }); fs.renameSync(tmp, file); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (err) {} throw e; }
}

/* ---- (Round r37) THE BRIDGE: one way in ----
   Every message goes through handle() or listen(): it must come from the page's own window, its main frame, at the page's own address, and
   its arguments be of the kinds named (guard.js). The page is taken for hostile: it never gives the shell a path to act on that a person
   did not pick in this session (granted, below). What is refused is logged: refused.log in the data folder, the channel and the reason,
   never the content. */
const GUARD = require("./guard.js");
let refusals = 0;
function refuse(channel, why) {
  if (++refusals > 200) return;                            // (a page that keeps asking fills no disk)
  console.warn("Gusset: refused " + channel + ": " + why);
  try {
    const log = path.join(DATA, "refused.log"), big = fs.existsSync(log) && fs.statSync(log).size > 64*1024;
    fs.writeFileSync(log, new Date().toISOString() + " " + channel + ": " + why + "\n", { flag: big ? "w" : "a" });
  } catch (e) {}
}
function whyNot(e, kinds, args) {
  const wc = win && !win.isDestroyed() ? win.webContents : null;
  if (!wc || e.sender !== wc) return "not the program's window";
  const f = e.senderFrame;
  if (!f || f !== wc.mainFrame || !GUARD.sameFile(GUARD.fileOf(f.url), PAGE)) return "not the program's page";
  return GUARD.badArgs(kinds, args);
}
function handle(channel, kinds, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const why = whyNot(e, kinds, args);
    if (why) { refuse(channel, why); throw new Error("refused: " + why); }
    return fn(...args);
  });
}
function listen(channel, kinds, fn) {
  ipcMain.on(channel, (e, ...args) => {
    const why = whyNot(e, kinds, args);
    if (why) { refuse(channel, why); e.returnValue = { error: "refused: " + why }; return; }      // (always answered: a sendSync waits for it)
    fn(e, ...args);
  });
}
const notPicked = (channel, why) => { refuse(channel, why); return new Error(why); };
// a place a dialog returned: never a file the system would run
function writable(channel, file) {
  if (GUARD.runnable(file)) throw notPicked(channel, "Gusset doesn't write programs: choose another file name");
  return file;
}

/* ---- the page's own storage (kv()): files in the data folder ----
   pdraft:doc -> autosave.json, pdraft:doc.unreadable.<time> -> autosave.unreadable.<time>.json; any other key the page
   keeps there (pdraft:library, pdraft:flags) -> store/<key>.json. Synchronous, like the localStorage it stands in for,
   so the save on closing is not lost. */
function storeFile(key) {
  if (/^pdraft:doc[\w.-]*$/.test(key)) return path.join(DATA, key.replace("pdraft:doc", "autosave") + ".json");
  if (/^pdraft:[a-z][\w-]*$/.test(key)) return path.join(DATA, "store", key.slice(7) + ".json");
  throw new Error("unknown key " + key);
}
listen("store", "s s v?", (e, op, key, val) => {
  try {
    if (!["get", "set", "remove", "path"].includes(op)) throw new Error("unknown operation " + op);
    const f = storeFile(key);
    if (op === "get") e.returnValue = { value: fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null };
    else if (op === "set") { writeAtomic(f, String(val)); e.returnValue = {}; }
    else if (op === "remove") { fs.rmSync(f, { force: true }); e.returnValue = {}; }
    else e.returnValue = { value: f };
  } catch (err) { e.returnValue = { error: err.message }; }
});

/* ---- files ---- */
// (read once the old folder's have been brought over: loadLists() at the start)
let recent = [];
// the page may only write to files the user picked, opened or was handed
// (Round r37) in this session: an Open or Save As dialog, a pick in the shell's own Recent menu, or the system handing a file over. The
// page's paths are only looked up here (the very same text), never added
const granted = new Set();
// (file names are told apart by case on Linux only)
const same = (a, b) => (process.platform === "linux" ? a === b : a.toLowerCase() === b.toLowerCase());
function remember(file) {
  granted.add(file);
  recent = [file, ...recent.filter(p => !same(p, file))].slice(0, 10);
  try { writeAtomic(RECENT, JSON.stringify(recent)); } catch (e) {}
  app.addRecentDocument(file);
}
// a version 12 pattern file is handed to the page as its bytes (data), anything else (an older pattern file, a DXF) as text
/* A pattern file of version 11 or older is JSON text; saving it writes version 12 over it, which no earlier build
   can open. So the first time that happens the original is copied to "<name>.v11.pdraft" beside it, without asking.
   Once a file: after the save the file is version 12 and there is nothing to keep. A copy that is already there is
   never written over. Returns the copy's path if one was made just now, otherwise null; throws if the copy could
   not be made (the save is then not done). data: what is about to be written. */
function keepV11(file, data) {
  const zip = (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
  if (!/\.pdraft$/i.test(file) || typeof data === "string" || !zip(data) || !fs.existsSync(file)) return null;
  const fd = fs.openSync(file, "r"), head = Buffer.alloc(4), n = fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  if (n === 0 || zip(head.subarray(0, n))) return null;        // empty, or version 12 already
  const copy = file.replace(/\.pdraft$/i, "") + ".v11.pdraft";
  try { fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL); }
  catch (e) { if (e.code === "EEXIST") return null; throw new Error("the original could not be kept as " + path.basename(copy) + " (" + e.message + "), so nothing was saved"); }
  return copy;
}
// a pattern file of version 12 or later and a project file (.zprj, .zpac) as their bytes, anything else as text
function readFile(file) {
  const buf = fs.readFileSync(file);
  remember(file);
  const zip = buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 3 && buf[3] === 4;
  return zip || BINARY.test(file) ? { path: file, name: path.basename(file), data: buf } : { path: file, name: path.basename(file), text: buf.toString("utf8") };
}
handle("file:open", "", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: FILTERS });
  return r.canceled || !r.filePaths[0] ? null : readFile(r.filePaths[0]);
});
/* The avatar (an .fbx or .glb, tens of megabytes): the page gets its bytes. A file can be
   read again only if it was picked through the dialog in this session (Round r37; a list kept from
   earlier sessions, avatars.json, is no longer read or written), or is a preset. */
const avatars = new Set();
const SAVED = path.join(DATA, "saved-files.json");
let saved = [];                                            // (Round r37) the pattern files exports wrote: what Show in Explorer may show
function loadLists() {
  const list = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")).filter(p => typeof p === "string"); } catch (e) { return []; } };
  recent = list(RECENT); saved = list(SAVED);
}
const avatarFile = (file) => ({ path: file, name: path.basename(file), data: fs.readFileSync(file) });
handle("avatar:pick", "", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: [{ name: "Avatar or pose", extensions: ["fbx", "glb", "gltf"] }, { name: "All files", extensions: ["*"] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  avatars.add(file);
  return avatarFile(file);
});
/* The presets of the Load Avatar dialog: [card, file] with the file assets/avatar/presets/<file>.glb (or .gltf, .fbx) beside
   the page and an optional picture of the same name for its card: { male: { path, name, thumb } }. The first is the default.
   (The same list as AV_PRESETS in the page; a card that is still to come has no file and is not listed.) */
const PRESETS = path.join(path.dirname(PAGE), "assets", "avatar", "presets"), PRESET_FILES = [["male", "marty"], ["female", "jessica"]];
function presetList() {
  const out = {};
  let names = [];
  try { names = fs.readdirSync(PRESETS); } catch (e) { return out; }
  const pick = (key, exts) => exts.map(x => names.find(n => n.toLowerCase() === key + "." + x)).find(Boolean);
  for (const [key, file] of PRESET_FILES) {
    const model = pick(file, ["glb", "gltf", "fbx"]), pic = pick(file, ["png", "jpg", "jpeg", "webp"]);
    if (!model) continue;
    let thumb = null;
    if (pic) try { const b = fs.readFileSync(path.join(PRESETS, pic)); if (b.length < 4e6) thumb = "data:image/" + path.extname(pic).slice(1).toLowerCase().replace("jpg", "jpeg") + ";base64," + b.toString("base64"); } catch (e) {}
    out[key] = { path: path.join(PRESETS, model), name: model, thumb };
  }
  return out;
}
handle("avatar:presets", "", () => presetList());
handle("avatar:read", "s?", (file) => {
  if (!file) return null;                                   // (no avatar is loaded by default: a session starts with none)
  // refused as an answer, not thrown: Electron writes a stack trace to the console for every handler that throws
  if (!avatars.has(file) && !Object.values(presetList()).some(p => p.path === file)) { refuse("avatar:read", "not picked in this session"); return { refused: "pick the avatar through Load Avatar once" }; }
  return avatarFile(file);
});
/* (Round r37) Recent Files is the shell's own menu, from its own list. The page gives only where it opens and is told only what was picked:
   it can neither read the list nor open a file from it by itself (a click here is a person's). */
handle("file:recent-menu", "n n", (x, y) => new Promise((done) => {
  const list = recent.filter(p => fs.existsSync(p)), names = list.map(p => path.basename(p));
  let answered = false;
  const answer = (f) => { if (!answered) { answered = true; done(f); } };
  const pick = (file) => {
    if (!recent.includes(file)) { refuse("file:recent-menu", "not in the recent files"); return answer(null); }
    try { answer(readFile(file)); } catch (err) { answered = true; done({ failed: err.message }); }
  };
  const label = (p, k) => (names.indexOf(names[k]) === names.lastIndexOf(names[k]) ? names[k] : names[k] + "  (" + path.dirname(p) + ")").replace(/&/g, "&&");
  Menu.buildFromTemplate([{ label: list.length ? "Recent files" : "No recent files yet", enabled: false },
    ...list.map((p, k) => ({ label: label(p, k), toolTip: p, click: () => pick(p) }))])
    .popup({ window: win, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), callback: () => setTimeout(() => answer(null), 250) });      // (the close can come a moment before the click)
}));
// a file not picked in this session (recovered work's, say) is not written: the page is told, and asks with Save As
handle("file:save", "s d", (file, data) => {
  if (!granted.has(file) || !/\.pdraft$/i.test(file)) { refuse("file:save", "not a pattern file picked in this session"); return { ask: true }; }
  const text = GUARD.dataOf(data);
  const kept = keepV11(file, text);
  writeAtomic(file, text); remember(file);
  return { path: file, name: path.basename(file), kept: kept && path.basename(kept) };
});
handle("file:save-as", "s d", async (suggested, data) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: GUARD.saveStart(suggested, [...granted, ...recent]), filters: [{ name: "Pattern project", extensions: ["pdraft"] }] });
  if (r.canceled || !r.filePath) return null;
  writable("file:save-as", r.filePath);
  const text = GUARD.dataOf(data);
  const kept = keepV11(r.filePath, text);
  writeAtomic(r.filePath, text); remember(r.filePath);
  return { path: r.filePath, name: path.basename(r.filePath), kept: kept && path.basename(kept) };
});

/* ---- exports: DXF, SVG, BOM, tech pack, print files, the bug report: asked where, then written ----
   In a browser these are downloads; here the user picks the place. Resolves to { path, name }, or null if cancelled. */
const KINDS = { dxf: "DXF drawing", svg: "SVG picture", png: "PNG picture", pdf: "PDF document", html: "Web page", xml: "XML file", json: "JSON file", txt: "Text file", pdraft: "Pattern project", plt: "HP-GL plotter file", obj: "OBJ model" };
function askWhere(channel, from, dir) {
  const suggested = GUARD.safeName(from, "export.txt"), ext = GUARD.extOf(suggested), known = GUARD.WRITES.has(ext);
  return dialog.showSaveDialog(win, { defaultPath: dir ? path.join(dir, suggested) : suggested, filters: [...(known ? [{ name: KINDS[ext] || ext.toUpperCase() + " file", extensions: [ext] }] : []), { name: "All files", extensions: ["*"] }] })
    .then((r) => (r.canceled || !r.filePath ? null : writable(channel, r.filePath)));
}
let lastExport = null;
function exported(file) {
  lastExport = file;
  if (!/\.pdraft$/i.test(file)) return;
  saved = [file, ...saved.filter(p => p !== file)].slice(0, 500);
  try { writeAtomic(SAVED, JSON.stringify(saved)); } catch (e) {}
}
handle("file:export", "s d", async (suggested, data) => {
  const file = await askWhere("file:export", suggested);
  if (!file) return null;
  writeAtomic(file, GUARD.dataOf(data));
  exported(file);
  return { path: file, name: path.basename(file) };
});
// (Round r29) the Render workspace's Show in Saved Folder: the file an export last wrote, no other path
handle("file:show-saved", "", () => { if (lastExport) shell.showItemInFolder(lastExport); return !!lastExport; });
/* (POST8, roadmap 2.F1) the Render workspace's File Path: a folder chosen here, where Save writes a render without asking. The shell keeps it
   (render-folder.json in this app's data folder, beside store/), never the page: a path names the user's own folders, and the page sees only
   the folder's last name. A folder that is gone is no folder: Save asks again. */
const renderDirFile = () => path.join(app.getPath("userData"), "render-folder.json");
function renderDir() {
  try {
    const p = JSON.parse(fs.readFileSync(renderDirFile(), "utf8")).path;
    return typeof p === "string" && path.isAbsolute(p) && fs.statSync(p).isDirectory() ? p : null;
  } catch (e) { return null; }
}
const renderDirInfo = () => { const p = renderDir(); return p ? { name: path.basename(p) || p } : null; };
// (Round r37) the folder written into without asking: one a person picked, or saved into through a dialog, in this session
let renderPicked = null;
handle("render:folder", "", () => renderDirInfo());
handle("render:folder-choose", "", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Where renders are saved", properties: ["openDirectory", "createDirectory"] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return renderDirInfo();
  writeAtomic(renderDirFile(), JSON.stringify({ path: r.filePaths[0] }));
  renderPicked = r.filePaths[0];
  return renderDirInfo();
});
handle("render:folder-clear", "", () => { writeAtomic(renderDirFile(), JSON.stringify({ path: null })); renderPicked = null; return null; });
// a render written into that folder under its own name (no folder of its own in it), "-2", "-3" … when one of that name is there; null without a folder
handle("render:save", "s d", async (name, data) => {
  const dir = renderDir();
  if (!dir) return null;
  const clean = GUARD.safeName(name, "render.png"), ext = path.extname(clean), stem = clean.slice(0, clean.length - ext.length);
  if (!GUARD.RENDERS.has(GUARD.extOf(clean))) throw notPicked("render:save", "only a render is saved there");
  let file = path.join(dir, clean);
  for (let k = 2; fs.existsSync(file); k++) { if (k >= 10000) throw new Error("too many files of that name"); file = path.join(dir, stem + "-" + k + ext); }
  if (renderPicked !== dir) {
    // (Round r37) the first save of a session into a folder kept from an earlier one asks, in that folder
    const asked = await askWhere("render:save", path.basename(file), dir);
    if (!asked) return { canceled: true };
    if (path.dirname(asked) === dir) renderPicked = dir;
    file = asked;
  }
  writeAtomic(file, GUARD.dataOf(data));
  exported(file);
  return { path: file, name: path.basename(file) };
});
/* (Round LIB-1 / C, the library's + ▸ Add Folder…) folders on disk the library reads: their paths kept here (library-folders.json in this app's
   data folder), never the page's: it sees each folder's id (a hash of its path) and name, and its files' names and kinds, and reads a file by
   its folder's id and its name. Only files lying in the folder itself, of the kinds the library takes; nothing is ever written into it. */
const libDirsFile = () => path.join(app.getPath("userData"), "library-folders.json");
const LIB_FILE_EXT = /\.(pdraft|json|glb|gltf|fbx|obj)$/i, LIB_FILE_MAX = 512 * 1024 * 1024;
const libDirId = (p) => require("crypto").createHash("sha1").update(p).digest("hex").slice(0, 12);
function libDirs() {
  try { const l = JSON.parse(fs.readFileSync(libDirsFile(), "utf8")); return Array.isArray(l) ? l.filter(p => typeof p === "string" && path.isAbsolute(p)) : []; } catch (e) { return []; }
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
const libDirInfo = () => libDirs().map(p => ({ id: libDirId(p), name: path.basename(p) || p, there: isDir(p) }));
const libDirOf = (id) => libDirs().find(p => libDirId(p) === id) || null;
// what a file is, as the page's libFileKind() reads it: by its extension, a .json by its first bytes
function libFileKind(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (ext === "pdraft") return "garment";
  if (ext === "glb" || ext === "gltf" || ext === "fbx") return "avatar";
  if (ext === "obj") return "accessory";
  let head = "";
  try { const fd = fs.openSync(file, "r"), b = Buffer.alloc(4096), n = fs.readSync(fd, b, 0, 4096, 0); fs.closeSync(fd); head = b.toString("utf8", 0, n); } catch (e) { return ""; }
  const g = /"gusset"\s*:\s*"([a-z-]+)"/.exec(head), k = /"kind"\s*:\s*"([a-z]+)"/.exec(head);
  if (g && g[1] === "pose") return "pose";
  if (g && g[1] === "library-item") return k && ["fabric", "button", "buttonhole", "topstitch", "puckering", "trim", "zipper"].includes(k[1]) ? k[1] : "";
  return /"pieces"\s*:/.test(head) || !g ? "garment" : "";
}
// (Round r37) a folder's files are read once a person picked it, or said yes to the shell's own question, in this session
const libAllowed = new Set();
let libAsk = null;
async function libMayRead(dir) {
  while (libAsk) await libAsk;                             // (one question at a time)
  if (libAllowed.has(dir)) return true;
  let close;
  libAsk = new Promise((r) => { close = r; });
  try {
    const r = await dialog.showMessageBox(win, { type: "question", buttons: ["Allow", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, title: APP_NAME,
      message: "Open files from the library folder “" + (path.basename(dir) || dir) + "”?", detail: dir + "\n\nAsked once each time Gusset runs." });
    if (r.response !== 0) return false;
    libAllowed.add(dir);
    return true;
  } finally { libAsk = null; close(); }
}
handle("lib:folders", "", () => libDirInfo());
handle("lib:folder-add", "", async () => {
  const r = await dialog.showOpenDialog(win, { title: "A folder for the library", properties: ["openDirectory"] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return libDirInfo();
  const p = r.filePaths[0];
  libAllowed.add(p);
  writeAtomic(libDirsFile(), JSON.stringify([...libDirs().filter(x => x !== p), p]));
  return libDirInfo();
});
handle("lib:folder-remove", "s", (id) => { writeAtomic(libDirsFile(), JSON.stringify(libDirs().filter(p => libDirId(p) !== id))); return libDirInfo(); });
handle("lib:folder-files", "s", (id) => {
  const dir = libDirOf(id);
  if (!dir || !isDir(dir)) return [];
  const out = [];
  for (const n of fs.readdirSync(dir)) {
    if (!LIB_FILE_EXT.test(n)) continue;
    const f = path.join(dir, n);
    let s = null; try { s = fs.statSync(f); } catch (err) { continue; }
    if (!s.isFile() || s.size > LIB_FILE_MAX) continue;
    const kind = libFileKind(f);
    if (kind) out.push({ name: n, kind, date: s.mtime.toISOString().slice(0, 10) });
  }
  return out;
});
// a file of a library folder: by its folder's id and its own name only (no path from the page reaches the disk)
const libFileOf = (id, name) => { const dir = libDirOf(id), n = path.basename(String(name || "")); return dir && n && LIB_FILE_EXT.test(n) ? path.join(dir, n) : null; };
handle("lib:folder-read", "s s", async (id, name) => {
  const dir = libDirOf(id), f = libFileOf(id, name);
  // (a name the folder really lists, and no link out of it)
  if (!dir || !f || !fs.readdirSync(dir).includes(path.basename(f))) throw notPicked("lib:folder-read", "not a file of a library folder");
  if (!(await libMayRead(dir))) throw notPicked("lib:folder-read", "the folder was not allowed");
  const s = fs.lstatSync(f);
  if (!s.isFile() || s.size > LIB_FILE_MAX) throw notPicked("lib:folder-read", "not a file of a library folder");
  return fs.readFileSync(f);
});
handle("lib:folder-show", "s s", (id, name) => { const f = libFileOf(id, name); if (!f || !fs.existsSync(f)) return false; shell.showItemInFolder(f); return true; });
// (Round LIB-1 / C, Default Files ▸ the picture beside a saved project) <name>.png beside a .pdraft this shell has just written (Save, Save As,
// or an export such as Save to Library's file): no other place
const ownPng = new Set();                                  // (Round r37) the pictures this session wrote, or was told to replace
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
handle("file:png-beside", "s b", async (file, data) => {
  if (!/\.pdraft$/i.test(file) || !(granted.has(file) || file === lastExport)) throw notPicked("file:png-beside", "only beside a file just saved");
  const png = file.replace(/\.pdraft$/i, ".png"), pic = GUARD.dataOf(data);
  if (!pic.subarray(0, 8).equals(PNG_HEAD)) throw notPicked("file:png-beside", "that is no PNG picture");
  if (!ownPng.has(png) && fs.existsSync(png)) {
    const r = await dialog.showMessageBox(win, { type: "question", buttons: ["Replace", "Keep It"], defaultId: 1, cancelId: 1, noLink: true, title: APP_NAME,
      message: "Replace the picture " + path.basename(png) + "?", detail: png + "\n\nThe picture beside a saved project is written under this name." });
    if (r.response !== 0) return null;
  }
  writeAtomic(png, pic);
  ownPng.add(png);
  return { path: png, name: path.basename(png) };
});
// (Round BETA8-1 / K) the library's Show in Explorer: only an absolute path to a .pdraft file that is there; nothing is read or opened
// (Round r37) and only one the shell itself knows (saved, exported or recent): no other path is even looked at (a share would be asked)
handle("file:show", "s", (p) => {
  if (!/\.pdraft$/i.test(p) || !(granted.has(p) || recent.includes(p) || saved.includes(p))) { refuse("file:show", "not a file this shell saved"); return false; }
  try { if (!fs.statSync(p).isFile()) return false; } catch (err) { return false; }
  shell.showItemInFolder(p);
  return true;
});
// the page's print file (sheets sized in mm, an @page rule) made into a PDF of the same size by Chromium's own PDF writer
/* (Round r37) the sheets are the page's text, so their window may fetch nothing: no script, a session of its own that answers only
   for the sheets' own file and pictures inside it (a frame or a picture naming another file of the disk would be printed). */
const sheetFiles = new Set();
let sheetSes = null;
function sheetSession() {
  if (sheetSes) return sheetSes;
  sheetSes = session.fromPartition("gusset-sheets");
  sheetSes.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^data:/i.test(d.url) && d.url !== "about:blank" && ![...sheetFiles].some(f => GUARD.sameFile(GUARD.fileOf(d.url), f)) }));
  sheetSes.setPermissionRequestHandler((wc, p, done) => done(false));
  sheetSes.setPermissionCheckHandler(() => false);
  sheetSes.on("will-download", (e) => e.preventDefault());
  return sheetSes;
}
async function withSheets(html, opts, work) {
  const dir = fs.mkdtempSync(path.join(app.getPath("temp"), "pdraft-sheets-")), file = path.join(dir, "sheets.html");
  fs.writeFileSync(file, html);
  sheetFiles.add(file);
  const w = new BrowserWindow({ show: false, ...opts, webPreferences: { session: sheetSession(), javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
  try {
    await w.loadFile(file);
    lockDown(w.webContents);
    return await work(w.webContents);
  } finally {
    w.destroy(); sheetFiles.delete(file);
    try { fs.rmSync(file, { force: true }); fs.rmdirSync(dir); } catch (e) {}      // (only that file and its then empty folder)
  }
}
const htmlToPdf = (html) => withSheets(html, {}, (wc) => wc.printToPDF({ preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
handle("file:pdf", "s t", async (suggested, html) => {
  const file = await askWhere("file:pdf", suggested);
  if (!file) return null;
  writeAtomic(file, await htmlToPdf(html));
  return { path: file, name: path.basename(file) };
});
/* Help ▸ Save Bug Report…: the text where the user chooses, and (if asked for) a copy of the open document beside it,
   under a name of its own that is never one already there, so no pattern file of the user's is written over. */
handle("file:bug-report", "s t b?", async (suggested, text, doc) => {
  const file = await askWhere("file:bug-report", suggested);
  if (!file) return null;
  writeAtomic(file, text);
  let copy = null;
  if (doc) {
    const base = file.replace(/\.[^.\\/]*$/, "") + " (document)";
    for (let n = 1; !copy; n++) { const c = base + (n > 1 ? " " + n : "") + ".pdraft"; if (!fs.existsSync(c)) copy = c; }
    writeAtomic(copy, GUARD.dataOf(doc));
  }
  return { path: file, name: path.basename(file), copy: copy && path.basename(copy) };
});

/* ---- the clipboard, the build's facts, the feedback link ---- */
handle("clipboard:write", "t", async (text) => { await clipboard.writeText(text); return true; });      // (a promise in newer Electron)
handle("app:info", "", () => INFO);
// only the one link in config.js is opened, and only a web page or a mail: the page cannot open anything else
handle("feedback:open", "", async () => {
  const url = CONFIG.feedbackUrl;
  if (!/^(https:\/\/|mailto:)/i.test(url)) throw new Error("no feedback link is set in config.js");
  await shell.openExternal(url);
  return url;
});
// (Round r24) updates (desktop/updates.js): asked by the page only, never on their own; the download page (config.js, Round
// r28), else the configured source's release page, is the one other link the shell opens
const UPDATES = require("./updates.js").make({ app, env: process.env, platform: process.platform, meta: META, downloadPage: CONFIG.downloadUrl,
  send: (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); }, openExternal: (u) => shell.openExternal(u) });
handle("updates:state", "", () => UPDATES.state());
handle("updates:check", "", () => UPDATES.check());
handle("updates:download", "", () => UPDATES.download());
handle("updates:install", "", () => UPDATES.install());
handle("updates:page", "", () => UPDATES.openPage());
// (a Mac) the text-field commands an Edit menu would give, for the text field that has the focus
const EDITS = ["copy", "cut", "paste", "selectAll", "undo", "redo"];
// (Round r37) paste hands the clipboard to the page: only straight after a person's own Cmd+V
let pasteKeyAt = -1e9;
listen("edit", "s", (e, what) => {
  if (!MAC || !EDITS.includes(what)) return refuse("edit", "no such command here");
  if (what === "paste") { const fresh = Date.now() - pasteKeyAt < 1000; pasteKeyAt = -1e9; if (!fresh) return refuse("edit", "no paste key was pressed"); }
  e.sender[what]();
});

// the files named on a command line: a double-click, "Open with", files dropped on the exe (Windows, Linux), a second launch
// (Round r38: every one of them, where only the first was taken; GUARD.handedFiles())
const isFileHere = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
const fileArgs = (argv, cwd) => GUARD.handedFiles(argv, isFileHere, cwd, !!process.defaultApp);      // (run from source: the first argument is the app itself)
/* (a Mac hands each file to the app as an event of its own, not on the command line, and they can come before the window. Round r38:
   the events of one double-click or drop come within moments of each other, so they are gathered and handed over together.
   Not tested on a Mac: written to the same rule as Windows) */
let loaded = false, early = [];
const MAC_GATHER = 300;
let macFiles = [], macTimer = null;
app.on("open-file", (e, file) => {
  e.preventDefault();
  macFiles.push(file);
  clearTimeout(macTimer);
  macTimer = setTimeout(() => {
    const files = macFiles.splice(0);
    if (win && loaded) { if (!TEST_WIN) { if (win.isMinimized()) win.restore(); win.focus(); } handOver(files); } else early.push(...files);
  }, MAC_GATHER);
});
/* The files handed over go to the page. One file as it always went (the page opens it as File ▸ Open does). Several (Round r38) as
   a list, each read here or named with why it is not, and the page takes them as it takes several files dropped on its window
   (Round r36): the first project opened, every DXF imported, one box naming each file and what was done. Each file read counts as
   picked by the person (readFile() → remember()), as a file the system hands over always did. */
function handOver(files) {
  if (!win) return;
  const list = [];
  for (const f of files || []) if (f && !list.some(g => same(g, f))) list.push(f);
  if (!list.length) return;
  const plan = GUARD.handedPlan(list);
  if (plan.length === 1 && !plan[0].why) {
    try { win.webContents.send("open-file", readFile(plan[0].path)); }
    catch (err) { dialog.showErrorBox("Couldn't open the file", plan[0].path + "\n\n" + err.message); }
    return;
  }
  win.webContents.send("open-file", plan.map((x) => {
    if (x.why) return { name: x.name, failed: x.why };
    try { return readFile(x.path); } catch (err) { return { name: x.name, failed: "could not be read (" + (err.code || err.message) + ")" }; }
  }));
}

/* ---- printing ----
   The pages (one SVG per sheet, sized in mm) go to a hidden window and from there to
   the system print dialog: 100 % scale, no margins, the sheet size the page was laid
   out for. Nothing is scaled to fit, so a millimetre in the drawing is a millimetre
   on paper and the 50 mm check line on the first sheet holds.
   pw, ph = the sheet in mm, as printPlan() worked it out. Resolves to "" or why it failed. */
handle("print", "t n n", (html, pw, ph) => withSheets(html, { parent: win }, (wc) => new Promise((done) => wc.print({
  silent: false, printBackground: true, scaleFactor: 100, margins: { marginType: "none" },
  landscape: pw > ph, pageSize: { width: Math.round(Math.min(pw, ph)*1000), height: Math.round(Math.max(pw, ph)*1000) },   // microns
}, (ok, why) => done(ok ? "" : String(why || "failed"))))));

/* ---- the start-up splash (Round r24; Round r32: until the program is fully ready) ----
   A small window of its own (drafter/splash.html: the mark sewing itself together), the first thing made once the app can
   open windows. The page's window is made hidden and stays hidden while the page starts: it says when it is fully ready
   ("app:ready": both windows drawn, its panels built, the unsaved work's check answered; the page's startReady()). Then the
   page's window is shown and the splash closed in the same moment (pageUp()), never sooner than SPLASH_MIN after the splash
   came, so it never only flashes; never a grey window with a spinner. The splash's animation plays on meanwhile (its own
   page; under reduced motion it stands still with a thin line). SPLASH_LATE: the page's window is shown then whatever the
   page says, and the page told so ("start-late"), which says it in one line. */
const SPLASH_MIN = 1000, SPLASH_LATE = 30000;
/* (POST8 batch 0o, the maintainer's brief: test windows popped up every few seconds and took the focus) TEST WINDOWS. Only for a check
   that starts the app: PDRAFT_TEST_WINDOWS, honoured only beside PDRAFT_USER_DATA (a check's temp data folder, desktop/test-data.js, which
   sets "hidden" by default), so the app a person starts behaves exactly as before.
     hidden    the splash is never shown; the page's window is shown without the focus (showInactive()) off every display, with no taskbar
               entry: a real window to the page (frames, the wheel, the pointer, its worker: a window never shown gets no animation frames)
               that no one sees. Chromium's own occlusion and background throttling are off for such a run
     inactive  shown without taking the focus (showInactive()), on the display PDRAFT_TEST_DISPLAY names (1 the first), else the last
               one; never brought to the front. For a check that needs a window on the screen
   PDRAFT_TEST_SHOW=1 shows them as the app does, to watch a check. */
const TEST_WIN = (() => {
  // a check's run: a temp data folder (PDRAFT_USER_DATA), a temp app-data folder (PDRAFT_APP_DATA, refused above outside the temp folder), or a
  // test build of another name (scripts/update-test.js: its own data folder); never the Gusset a person starts
  const check = !!process.env.PDRAFT_USER_DATA || !!process.env.PDRAFT_APP_DATA || (!!PKG.dataFolder && PKG.dataFolder !== "Gusset");
  if (!check || process.env.PDRAFT_TEST_SHOW === "1") return null;
  const m = process.env.PDRAFT_TEST_WINDOWS;
  return m === "hidden" || m === "inactive" ? m : null;
})();
const TEST_WEB = TEST_WIN ? { backgroundThrottling: false } : {};
if (TEST_WIN) {
  // (0o) a test run only: a window off the screens or behind others still draws and runs its timers
  // (BETA9-FIX: and a Mac's, MacWebContentsOcclusion, which would take its see-through window for covered; one value, as the last one given counts)
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion,MacWebContentsOcclusion");
  for (const s of ["disable-renderer-backgrounding", "disable-background-timer-throttling", "disable-backgrounding-occluded-windows"]) app.commandLine.appendSwitch(s);
  // (BETA9-FIX) a Mac's check run: no Dock icon and not in the app switcher (its window is see-through there, testShowInactive())
  if (TEST_WIN === "hidden" && process.platform === "darwin") app.whenReady().then(() => { try { if (app.dock) app.dock.hide(); } catch (e) {} });
}
// a test window shown without the focus: "inactive" on the chosen display (its work area's top left, inset), "hidden" off every display
function testShowInactive(w) {
  if (!w || w.isDestroyed()) return;
  try {
    const { screen } = require("electron"), all = screen.getAllDisplays(), b = w.getBounds();
    if (TEST_WIN === "hidden" && process.platform === "darwin") {
      // (BETA9-FIX) macOS keeps every window on a screen (the release run's Mac put it back at 0, 25): there it is shown fully see-through
      // instead, the mouse passing through it, and the app kept out of the Dock and the app switcher (TEST_WIN above); the page still draws
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    } else if (TEST_WIN === "hidden") {
      const left = Math.min(...all.map(d => d.bounds.x)), top = Math.min(...all.map(d => d.bounds.y));
      w.setSkipTaskbar(true);
      w.setBounds({ x: left - b.width - 400, y: top, width: b.width, height: b.height });
    } else {
      const n = Math.round(+process.env.PDRAFT_TEST_DISPLAY), d = all[n >= 1 && n <= all.length ? n - 1 : all.length - 1];
      if (d) { const a = d.workArea; w.setBounds({ x: a.x + 20, y: a.y + 20, width: Math.min(b.width, a.width - 40), height: Math.min(b.height, a.height - 40) }); }
    }
  } catch (e) {}
  w.showInactive();
}
let splash = null, splashAt = 0;
function showSplash() {
  splashAt = Date.now(); mark("splashAsked");      // (POST8 batch 0r) where SPLASH_MIN counts from (startup-time.js, startup-built.js)
  splash = new BrowserWindow({
    width: 260, height: 240, center: true, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: !TEST_WIN, show: !TEST_WIN, focusable: !TEST_WIN, backgroundColor: "#1F1F1F", title: APP_NAME,      // (0o: a check's never shown)
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, devTools: false },
  });
  lockDown(splash.webContents);
  splash.on("closed", () => { splash = null; mark("splashGone"); startLog(); });      // (POST8 batch 0r) written: the log was last written as the page's window showed, a moment before
  splash.once("show", () => mark("splashShown"));
  splash.webContents.once("did-finish-load", () => mark("splashLoaded"));
  splash.loadFile(SPLASH).catch(() => {});
}
// the page is ready (or SPLASH_LATE has passed: late): its window shown and the splash closed together, SPLASH_MIN after the splash came at the earliest
let upAsked = false;
function pageUp(w, late) {
  if (upAsked || w.isDestroyed()) return;
  upAsked = true;
  setTimeout(() => {
    if (w.isDestroyed()) return;
    if (TEST_WIN) { if (!w.isVisible()) testShowInactive(w); }      // (0o) a check's: never in front, "hidden" off every display
    else if (!TEST_WIN && !w.isVisible()) w.show();
    if (splash) splash.destroy();
    if (late) w.webContents.send("start-late", SPLASH_LATE/1000);
  }, splash ? Math.max(0, SPLASH_MIN - (Date.now() - splashAt)) : 0);
}

/* ---- the window ---- */
/* (Round r37) No window of this app goes anywhere or opens another. A link to the program's own site (config.js) that the page's
   window asks to open goes to the system's browser (outside); every other is refused and logged. */
function lockDown(wc, outside) {
  const stop = (e) => { e.preventDefault(); refuse("navigation", "left where it is"); };
  wc.on("will-navigate", stop);
  wc.on("will-redirect", stop);
  wc.on("will-frame-navigate", (e) => { if (!e.isMainFrame && e.url !== "about:srcdoc" && e.url !== "about:blank") stop(e); });      // (the main frame's is will-navigate's)
  wc.on("will-attach-webview", (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    const to = outside ? GUARD.outsideLink(url, [CONFIG.downloadUrl, CONFIG.feedbackUrl]) : null;
    if (to) shell.openExternal(to).catch(() => {});
    else refuse("window.open", "not the program's site");
    return { action: "deny" };
  });
}
/* (Round r37) The page's session: requests only for the program's own files and what is in the page's memory (a file: page could
   otherwise load any file of the disk or of a share, and the CSP's 'self' is every file there); the permissions the program uses and no
   other; no download (every save goes through a dialog of the shell's). The updater has a session of its own. */
function sessionSetup() {
  const ses = session.defaultSession, dir = path.dirname(PAGE), dev = !app.isPackaged;
  ses.webRequest.onBeforeRequest((d, done) => {
    const ok = GUARD.pageMay(d.url, dir, dev);
    if (!ok) refuse("request", "not the program's own file (" + String(d.url).split(":")[0].slice(0, 20) + ")");
    done({ cancel: !ok });
  });
  const may = (p) => p === "serial" || p === "clipboard-sanitized-write";      // the plotter's port, Copy Current Image
  const ours = (wc) => !wc || (!!win && !win.isDestroyed() && wc === win.webContents);
  ses.setPermissionRequestHandler((wc, p, done) => { const ok = may(p) && ours(wc); if (!ok) refuse("permission", String(p)); done(ok); });
  ses.setPermissionCheckHandler((wc, p) => may(p) && ours(wc));
  ses.on("will-download", (e) => { e.preventDefault(); refuse("download", "saves go through the dialogs"); });
}
/* (Round BETA8-1 / C2, roadmap 1.H18: the Plotter box's Port) The page plots to a serial port through the browser's Web Serial: asked for
   a port, Chromium lets the shell choose; the shell hands the list to the page, which shows it, and the one picked (or none) comes back.
   Only a serial port a person chose is the page's (Round r37: no handler that allows it every port; the choice itself is the grant). */
let serialPick = null, serialIds = new Set();
function serialSetup(w) {
  const ses = w.webContents.session;
  ses.on("select-serial-port", (event, list, wc, callback) => {
    event.preventDefault();
    if (serialPick) serialPick("");
    serialPick = callback;
    serialIds = new Set((list || []).map(p => p.portId));
    wc.send("serial-ports", (list || []).map(p => ({ id: p.portId, name: String(p.displayName || p.portName || p.portId) })));
  });
}
handle("serial:pick", "s?", (id) => {
  const cb = serialPick, ok = !!id && serialIds.has(id);
  serialPick = null; serialIds = new Set();
  if (id && !ok) refuse("serial:pick", "not a port that was offered");
  if (cb) cb(ok ? id : "");
  return !!cb;
});
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 720, minHeight: 480, backgroundColor: "#2b2b2d", title: APP_NAME + TITLE_TAIL,
    show: !splash && !TEST_WIN,                                      // (with the splash: shown when the page is ready, pageUp(); a check's: see TEST_WIN)
    ...(TEST_WIN ? { paintWhenInitiallyHidden: true, skipTaskbar: TEST_WIN === "hidden" } : {}),
    // the developer tools only when run from source (npm start, F12); a built app has none
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false, devTools: !app.isPackaged, ...TEST_WEB },
    // run from source, the window shows the app's icon (Electron's own otherwise); a built app has it in the executable
    ...(app.isPackaged ? {} : { icon: path.join(__dirname, "icons", process.platform === "win32" ? "icon.ico" : "png/256x256.png") }),
  });
  win.on("page-title-updated", (e, title) => { e.preventDefault(); win.setTitle(title + TITLE_TAIL); });
  // the page is the whole app: it never navigates away or opens windows (a file dropped on it would otherwise replace it)
  lockDown(win.webContents, true);
  try { win.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp"); } catch (e) {}
  if (MAC) win.webContents.on("before-input-event", (e, k) => { if (k.type === "keyDown" && k.meta && String(k.key).toLowerCase() === "v") pasteKeyAt = Date.now(); });
  serialSetup(win);                                               // (Round BETA8-1 / C2) the Plotter box's serial port
  // the page blocks closing when its autosave failed; a browser asks, Electron would just refuse to close
  win.webContents.on("will-prevent-unload", (e) => {
    const leave = dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Close anyway", "Stay"], defaultId: 1, cancelId: 1,
      message: "Autosave failed, so changes since the last Save will be lost.", detail: "Stay and use Save to keep your work." }) === 0;
    if (leave) e.preventDefault();
  });
  if (!app.isPackaged) win.webContents.on("before-input-event", (e, k) => { if (k.type === "keyDown" && k.key === "F12") win.webContents.toggleDevTools(); });
  win.webContents.once("did-finish-load", () => { loaded = true; handOver([...fileArgs(process.argv), ...early]); early = []; });
  win.on("closed", () => { win = null; loaded = false; });
  if (splash) {
    const w = win, late = setTimeout(() => pageUp(w, true), SPLASH_LATE);
    const ready = (e, ...args) => { if (whyNot(e, "", args)) return; ipcMain.removeListener("app:ready", ready); clearTimeout(late); mark("pageReady"); startLog(); pageUp(w, false); };
    ipcMain.on("app:ready", ready);
  }
  win.once("show", () => { mark("mainShown"); startLog(); });
  if (TEST_WIN && !splash) { const w = win; win.once("ready-to-show", () => testShowInactive(w)); }      // (0o) with no splash: once painted, never in front
  win.once("ready-to-show", () => mark("mainPaint"));
  win.webContents.once("did-finish-load", () => { mark("mainLoaded"); startLog(); });
  win.loadFile(PAGE);
}

/* The Mac's menu bar: the app's menu (About and Settings… open the page's own; Hide, Quit as every Mac app has them) and
   Window. The page's menus (File, Edit, …) stay in the window, as on Windows and Linux. A key reaches the page first: only
   one the page does not use goes to these menus (Cmd+H, Cmd+Q, Cmd+W, Cmd+M, Cmd+,: the page's own keys that were on
   those are on the Control key on a Mac, MAC_CTRL in the page). No Edit menu: the page has its own, and the text-field
   commands are asked for by the page ("edit", above). */
function macMenu() {
  const send = (what) => () => { if (win) win.webContents.send("app-menu", what); };
  return Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { label: "About " + app.name, click: send("about") }, { type: "separator" },
      { label: "Settings…", accelerator: "Cmd+,", click: send("settings") }, { type: "separator" },
      { role: "services" }, { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { role: "quit" },
    ] },
    { label: "Window", role: "window", submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "close" }, { type: "separator" }, { role: "front" }] },
  ]);
}

/* (Round rename-1) The first start: the old folder's settings, recent files and autosaves copied into this one (desktop/migrate.js),
   before anything here reads them. While the old app is still open its settings cannot be copied whole, so it is asked to be
   closed first; "Start Without Them" starts with nothing of it and does not ask again. A copy that fails is told, and the rest
   is copied at the next start. The line to show (INFO.notice) is shown by the page once it is up. */
function bringOver() {
  if (!OLD_DATA) return;
  try {
    while (MIGRATE.due(DATA, OLD_DATA) && MIGRATE.oldAppOpen(OLD_DATA)) {
      const r = dialog.showMessageBoxSync({ type: "info", buttons: ["Try Again", "Start Without Them"], defaultId: 0, cancelId: 1, title: app.name,
        message: MIGRATE.OLD_NAME + " is still open.",
        detail: "Close it, then press Try Again: its settings, recent files and unsaved work are then copied over to " + app.name + ", and its own folder is left as it is.\n\nStart Without Them: " + app.name + " starts with its own settings and does not ask again." });
      if (r === 1) return MIGRATE.decline(DATA);
    }
    const r = MIGRATE.run({ data: DATA, old: OLD_DATA });
    if (r.notice) INFO.notice = r.notice;
  } catch (e) { INFO.notice = "Not everything from " + MIGRATE.OLD_NAME + " could be brought over (" + e.message + "); the rest is tried at the next start."; }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // a second launch (double-clicking another file, or several) hands its files to the window that is already open
  // (Round r38: all of them; a relative path is the second launch's, so it is read from that launch's folder)
  app.on("second-instance", (e, argv, cwd) => {
    if (!win) return;
    if (!TEST_WIN) { if (win.isMinimized()) win.restore(); win.focus(); }      // (0o) a check's window never comes to the front
    handOver(fileArgs(argv, cwd));
  });
  app.whenReady().then(() => {
    // Windows and Linux: no menu bar, and with it none of its shortcuts: the page's own menu bar is the only one, and Ctrl+R
    // (Mirror Paste), Ctrl+N (New), Ctrl+W (Remove All Pins), Ctrl+H / J / K, Ctrl+Shift+I, Ctrl +/− and F11 all reach the page.
    // A Mac: the app's own first menu and Window, which every Mac app has, and nothing that doubles the page's menus
    // (Round r32) the splash as early as it can be: only the old folder's copy comes first (a few ms with nothing to copy), because a window made
    // before it writes Chromium's own files into the new data folder, which then no longer looks empty, and nothing would be brought over
    mark("ready");
    Menu.setApplicationMenu(MAC ? macMenu() : null);
    bringOver(); mark("broughtOver");
    sessionSetup();                                          // (Round r37) before the first window loads anything
    showSplash(); mark("splashMade");
    loadLists(); mark("lists");
    createWindow(); mark("mainMade");
  });
  app.on("window-all-closed", () => app.quit());
}
