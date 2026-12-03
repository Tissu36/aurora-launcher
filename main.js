// Just Aurora · Electron main process
const { app, BrowserWindow, ipcMain, dialog, shell, net } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { registerDownloadHandlers } = require("./download-manager");

const SEASONS = {
  c5s1: { title: "Chapter 5 · Season 1", short: "C5S1", version: "28.00", chapter: "Chapter 5", season: "Season 1" },
  c2s2: { title: "Chapter 2 · Season 2", short: "C2S2", version: "12.00", chapter: "Chapter 2", season: "Season 2" },
  c1s4: { title: "Chapter 1 · Season 4", short: "C1S4", version: "4.00", chapter: "Chapter 1", season: "Season 4" },
  c2s1: { title: "Chapter 2 · Season 1", short: "C2S1", version: "11.00", chapter: "Chapter 2", season: "Season 1" },
  c3s1: { title: "Chapter 3 · Season 1", short: "C3S1", version: "19.00", chapter: "Chapter 3", season: "Season 1" },
};
const EXE_REL = path.join("FortniteGame", "Binaries", "Win64", "FortniteClient-Win64-Shipping.exe");
function findBuildRoot(selectedPath) {
  let current = selectedPath;
  try { if (fs.existsSync(current) && fs.statSync(current).isFile()) current = path.dirname(current); } catch {}
  for (let i = 0; i < 12; i++) {
    const candidate = path.resolve(current);
    if (fs.existsSync(path.join(candidate, EXE_REL)) &&
        fs.existsSync(path.join(candidate, "FortniteGame")) &&
        fs.existsSync(path.join(candidate, "Engine"))) return candidate;
    const parent = path.dirname(candidate);
    if (parent === candidate) break;
    current = parent;
  }
  return "";
}

function findBuildRootInside(rootPath) {
  const queue = [{ dir: rootPath, depth: 0 }];
  let visited = 0;
  while (queue.length && visited < 3000) {
    const item = queue.shift(); visited++;
    const candidate = item.dir;
    if (fs.existsSync(path.join(candidate, EXE_REL)) &&
        fs.existsSync(path.join(candidate, "FortniteGame")) &&
        fs.existsSync(path.join(candidate, "Engine"))) return candidate;
    if (item.depth >= 7) continue;
    let entries = [];
    try { entries = fs.readdirSync(candidate, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if ([".git", "__macosx", "temp"].includes(entry.name.toLowerCase())) continue;
      queue.push({ dir: path.join(candidate, entry.name), depth: item.depth + 1 });
    }
  }
  return "";
}
function getExtractorPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "tools", "7zr.exe")
    : path.join(__dirname, "vendor", "7zr.exe");
}
const extractionJobs = new Map();

const SETTINGS_FILE = () => path.join(app.getPath("userData"), "settings.json");
const DEFAULTS = { activeSeason: "c5s1", buildPaths: {}, displayName: "", backendUrl: "http://127.0.0.1:3551", websiteUrl: "https://aurora-c5s1.vercel.app/" , closeOnLaunch: false };

function readSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE(), "utf8"));
    const buildPaths = { ...(saved.buildPaths || {}) };
    if (!buildPaths.c5s1 && saved.buildPath) buildPaths.c5s1 = saved.buildPath;
    return { ...DEFAULTS, ...saved, buildPaths };
  } catch { return { ...DEFAULTS, buildPaths: {} }; }
}
function writeSettings(patch) {
  const merged = { ...readSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(merged, null, 2));
  return merged;
}
function checkBuild(buildPath, seasonId) {
  if (!buildPath) return { ok: false, reason: "No build folder linked for this season." };
  const exe = path.join(buildPath, EXE_REL);
  const gameFolder = path.join(buildPath, "FortniteGame");
  const engineFolder = path.join(buildPath, "Engine");
  if (!fs.existsSync(gameFolder) || !fs.statSync(gameFolder).isDirectory() || !fs.existsSync(engineFolder) || !fs.statSync(engineFolder).isDirectory()) {
    return { ok: false, reason: "Wrong folder. Select the extracted build's main folder—the one containing both FortniteGame and Engine, not the ZIP file or the FortniteGame folder itself." };
  }
  if (!fs.existsSync(exe)) return { ok: false, reason: "The Fortnite executable is missing. Choose the correct extracted PC build folder." };
  const season = SEASONS[seasonId] || SEASONS.c5s1;
  const folder = path.basename(buildPath);
  const warning = folder && !folder.toLowerCase().includes(season.version.replace(".","")) && !folder.includes(season.version)
    ? "Folder name doesn't confirm this version. Double-check that you linked the correct season build."
    : "";
  return { ok: true, exe, warning };
}
let win;
let game = null;
registerDownloadHandlers({ ipcMain, net, app, BrowserWindow });
function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }
function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 980, minHeight: 640,
    frame: false, backgroundColor: "#101b2c", title: "Just Aurora",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, "src", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
}
app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());

ipcMain.handle("win:minimize", () => win?.minimize());
ipcMain.handle("win:close", () => win?.close());
ipcMain.handle("win:zoom", (_e, direction) => {
  if (!win || win.isDestroyed()) return 1;
  const current = win.webContents.getZoomFactor();
  const next = direction === "reset" ? 1 : Math.max(0.8, Math.min(1.25, current + (direction === "in" ? 0.05 : -0.05)));
  win.webContents.setZoomFactor(next);
  return next;
});
ipcMain.handle("settings:get", () => readSettings());
ipcMain.handle("settings:set", (_e, patch) => {
  const allowed = {};
  if (typeof patch?.displayName === "string") allowed.displayName = patch.displayName.slice(0, 24);
  if (typeof patch?.backendUrl === "string") allowed.backendUrl = patch.backendUrl.slice(0, 300);
  if (typeof patch?.websiteUrl === "string") allowed.websiteUrl = patch.websiteUrl.slice(0, 300);
  if (typeof patch?.activeSeason === "string" && SEASONS[patch.activeSeason]) allowed.activeSeason = patch.activeSeason;
  if (typeof patch?.closeOnLaunch === "boolean") allowed.closeOnLaunch = patch.closeOnLaunch;
  return writeSettings(allowed);
});
ipcMain.handle("seasons:list", () => Object.entries(SEASONS).map(([id, value]) => ({ id, ...value })));

ipcMain.handle("archive:prepare", async (_e, archivePath, seasonId) => {
  if (!SEASONS[seasonId]) return { ok: false, error: "Choose a season first." };
  const downloadsRoot = path.resolve(app.getPath("downloads"), "Aurora Builds");
  const archive = path.resolve(String(archivePath || ""));
  const relative = path.relative(downloadsRoot, archive);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || path.extname(archive).toLowerCase() !== ".7z") {
    return { ok: false, error: "Aurora can only extract a .7z build saved in Downloads / Aurora Builds." };
  }
  if (!fs.existsSync(archive) || !fs.statSync(archive).isFile()) return { ok: false, error: "The downloaded archive could not be found." };
  const extractor = getExtractorPath();
  if (!fs.existsSync(extractor)) return { ok: false, error: "Aurora's built-in extractor is missing. Please reinstall the launcher." };
  const base = path.join(path.dirname(archive), path.basename(archive, path.extname(archive)));
  let destination = base, suffix = 2;
  while (fs.existsSync(destination)) destination = base + " (" + suffix++ + ")";
  return { ok: true, archivePath: archive, destination, seasonId, seasonTitle: SEASONS[seasonId].title, archiveBytes: fs.statSync(archive).size };
});
ipcMain.handle("archive:extract", async (event, archivePath, destination, seasonId) => {
  const prepared = await (async () => {
    const downloadsRoot = path.resolve(app.getPath("downloads"), "Aurora Builds");
    const archive = path.resolve(String(archivePath || ""));
    const target = path.resolve(String(destination || ""));
    const ar = path.relative(downloadsRoot, archive), tr = path.relative(downloadsRoot, target);
    if (!SEASONS[seasonId] || !ar || ar.startsWith("..") || path.isAbsolute(ar) ||
        !tr || tr.startsWith("..") || path.isAbsolute(tr) ||
        path.extname(archive).toLowerCase() !== ".7z" || fs.existsSync(target)) return null;
    if (!fs.existsSync(archive) || !fs.existsSync(getExtractorPath())) return null;
    return { archive, target };
  })();
  if (!prepared) return { ok: false, error: "The archive or extraction destination is invalid. Please try the download again." };
  const jobId = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8);
  const child = spawn(getExtractorPath(), ["x", "-y", "-bsp1", "-o" + prepared.target, prepared.archive], { windowsHide: true });
  extractionJobs.set(jobId, child);
  const sendProgress = (state, detail, percent) => {
    if (!event.sender.isDestroyed()) event.sender.send("archive:progress", { state, detail, percent });
  };
  return await new Promise(resolve => {
    let output = "", settled = false;
    const finish = result => { if (settled) return; settled = true; extractionJobs.delete(jobId); resolve(result); };
    const onData = chunk => {
      output = (output + chunk.toString()).slice(-12000);
      const matches = output.match(/(\\d{1,3})%/g);
      const percent = matches ? Math.max(0, Math.min(99, Number(matches[matches.length - 1].replace("%", "")))) : null;
      sendProgress("extracting", "Unpacking Fortnite files…", percent);
    };
    child.stdout.on("data", onData); child.stderr.on("data", onData);
    child.on("error", error => finish({ ok: false, error: "Aurora couldn't start its built-in extractor: " + error.message }));
    child.on("close", code => {
      if (code !== 0) return finish({ ok: false, cancelled: code === 1, error: code === 1 ? "Extraction was cancelled or the archive is damaged." : "Extraction failed (7-Zip exit code " + code + "). Check that you have enough free disk space and that the .7z file downloaded completely." });
      sendProgress("verifying", "Checking Fortnite game files…", 100);
      const buildRoot = findBuildRootInside(prepared.target);
      if (!buildRoot) return finish({ ok: false, error: "Extraction finished, but Aurora couldn't find Engine, FortniteGame, and FortniteClient-Win64-Shipping.exe together. The archive may not contain a complete PC build." });
      const settings = readSettings();
      const buildPaths = { ...settings.buildPaths, [seasonId]: buildRoot };
      writeSettings({ buildPaths });
      finish({ ok: true, seasonId, buildPath: buildRoot, ...checkBuild(buildRoot, seasonId) });
    });
  });
});
ipcMain.handle("archive:cancel", () => {
  for (const child of extractionJobs.values()) { try { child.kill(); } catch {} }
  return extractionJobs.size > 0;
});

ipcMain.handle("build:pick", async (_e, seasonId) => {
  if (!SEASONS[seasonId]) return null;
  const r = await dialog.showOpenDialog(win, {
    title: "Select the extracted Fortnite build folder",
    buttonLabel: "Use this folder",
    properties: ["openDirectory", "dontAddToRecent"]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const selectedPath = r.filePaths[0];
  const buildRoot = findBuildRoot(selectedPath);
  if (!buildRoot) return { seasonId, buildPath: selectedPath, ok: false, reason: "Aurora couldn't find a complete Fortnite build. First extract the .7z archive. Then select the main extracted folder containing Engine and FortniteGame. Do not select the .7z file or an .exe file." };
  const settings = readSettings();
  const buildPaths = { ...settings.buildPaths, [seasonId]: buildRoot };
  writeSettings({ buildPaths });
  return { seasonId, buildPath: buildRoot, ...checkBuild(buildRoot, seasonId) };
});
ipcMain.handle("build:check", (_e, seasonId) => {
  const settings = readSettings();
  const buildPath = settings.buildPaths?.[seasonId] || "";
  return { seasonId, buildPath, ...checkBuild(buildPath, seasonId) };
});
ipcMain.handle("build:open", (_e, seasonId) => {
  const p = readSettings().buildPaths?.[seasonId];
  if (p) shell.openPath(p);
});
ipcMain.handle("fortforge:list", async (_e, seasonId) => {
  const season = SEASONS[seasonId];
  if (!season) return { ok: false, builds: [], error: "Unknown season." };
  const url = "https://fortforge.co.uk/api/v1/builds?" + new URLSearchParams({
    chapter: season.chapter, season: season.season, platform: "pc", per_page: "100", sort: "oldest"
  }).toString();
  try {
    const response = await net.fetch(url, { headers: { Accept: "application/json", "Cache-Control": "no-cache" } });
    const raw = await response.text();
    let json;
    try { json = JSON.parse(raw); } catch { throw new Error("FortForge returned a non-JSON catalogue response (HTTP " + response.status + ")."); }
    if (!response.ok) throw new Error((json.message || json.error || "FortForge catalogue request failed") + " (HTTP " + response.status + ").");
    const rows = Array.isArray(json.data) ? json.data : Array.isArray(json.builds) ? json.builds : [];
    if (!rows.length && Number(json.pagination?.total_items || 0) > 0) throw new Error("FortForge returned catalogue metadata but no build records. Refresh and try again.");
    const builds = rows.filter(b => String(b.platform || "pc").toLowerCase() === "pc").map(b => ({
      id: b.id, version: b.version || b.title, title: b.title || b.version,
      size: Number(b.file_size_bytes || 0), thumbnail: b.thumbnail_url || "",
      downloadUrl: b.download_url || ("https://fortforge.co.uk/api/v1/builds/" + encodeURIComponent(b.id) + "/download"),
      sourceUrl: "https://fortforge.co.uk/builds/" + encodeURIComponent(b.id),
      available: b.availability?.link_offline !== true
    }));
    return { ok: true, builds, total: Number(json.pagination?.total_items || builds.length) };
  } catch (error) {
    return { ok: false, builds: [], error: error.message || "Couldn't reach the FortForge build catalogue." };
  }
});
ipcMain.handle("fortforge:open", (_e, url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && parsed.hostname === "fortforge.co.uk") return shell.openExternal(parsed.href);
  } catch {}
  return false;
});
ipcMain.handle("backend:ping", async () => {
  const { backendUrl } = readSettings();
  if (!backendUrl) return { ok: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await net.fetch(backendUrl, { signal: controller.signal });
    return { ok: response.status < 500, status: response.status };
  } catch { return { ok: false }; }
  finally { clearTimeout(timeout); }
});
ipcMain.handle("open:external", (_e, url) => {
  try { const parsed = new URL(url); if (["https:", "http:"].includes(parsed.protocol)) return shell.openExternal(parsed.href); } catch {}
  return false;
});
ipcMain.handle("game:launch", (_e, seasonId) => {
  if (game) return { ok: false, reason: "The game process is already running." };
  const settings = readSettings();
  const season = SEASONS[seasonId];
  if (!season) return { ok: false, reason: "Choose a season first." };
  const buildPath = settings.buildPaths?.[seasonId] || "";
  const build = checkBuild(buildPath, seasonId);
  if (!build.ok) return { ok: false, reason: build.reason };
  if (!String(settings.displayName || "").trim()) return { ok: false, reason: "Set a display name in Settings first." };
  try {
    // Start the selected local executable without fabricated Epic credentials or anti-cheat bypass flags.
    game = spawn(build.exe, ["-epicapp=Fortnite", "-epicenv=Prod", "-epiclocale=en-us", "-epicportal"], {
      cwd: path.dirname(build.exe), detached: false, stdio: "ignore", windowsHide: false
    });
  } catch (error) { game = null; return { ok: false, reason: "Couldn't start the selected build: " + error.message }; }
  game.on("error", error => { game = null; send("game:status", { state: "closed", reason: error.message }); });
  game.on("exit", code => { game = null; send("game:status", { state: "closed", code }); });
  send("game:status", { state: "running", seasonId });
  if (settings.closeOnLaunch) setTimeout(() => win?.minimize(), 1200);
  return { ok: true };
});
ipcMain.handle("game:stop", () => { if (game) { game.kill(); return true; } return false; });
