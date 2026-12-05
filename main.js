// Aurora Launcher · main process. Made by Whykrushy · Aur Krushy
const { app, BrowserWindow, ipcMain, dialog, shell, net, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const sevenZip = require("7zip-bin");

const EXE_REL = path.join("FortniteGame", "Binaries", "Win64", "FortniteClient-Win64-Shipping.exe");
const SETTINGS_FILE = () => path.join(app.getPath("userData"), "settings.json");

const DEFAULTS = {
  buildPath: "",
  displayName: "",
  backendUrl: "http://127.0.0.1:3551",
  websiteUrl: "",
  authApiUrl: "https://ssoyhvajztypwgwdjqee.supabase.co/functions/v1/aurora-auth",
  closeOnLaunch: false,
  extraArgs: "",
};

function readSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE(), "utf8"));
    const merged = { ...DEFAULTS, ...saved };
    merged.authApiUrl = DEFAULTS.authApiUrl;
    return merged;
  } catch { return { ...DEFAULTS }; }
}
function writeSettings(next) {
  const merged = { ...readSettings(), ...next };
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(merged, null, 2));
  return merged;
}

function checkBuild(buildPath) {
  if (!buildPath) return { ok: false, reason: "No build folder picked yet." };
  const exe = path.join(buildPath, EXE_REL);
  if (!fs.existsSync(exe) || !fs.existsSync(path.join(buildPath, "Engine"))) return { ok: false, reason: "Can't find FortniteClient-Win64-Shipping.exe in that folder. Pick the folder that has FortniteGame + Engine inside." };
  const looks28 = /28[._-]?\d{0,2}/.test(path.basename(buildPath));
  return { ok: true, exe, warning: looks28 ? "" : "Folder name doesn't say 28.xx. Make sure it's the Chapter 5 Season 1 build." };
}

const SESSION_FILE = () => path.join(app.getPath("userData"), "account-session.bin");

function readSession() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const raw = safeStorage.decryptString(fs.readFileSync(SESSION_FILE()));
    try { return JSON.parse(raw); } catch { return { access_token: raw }; }
  } catch { return null; }
}
function readSessionToken() {
  const session = readSession();
  return session?.access_token || null;
}
function saveSessionToken(token, refreshToken = null) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure Windows storage is unavailable. Update Windows and try again.");
  fs.mkdirSync(path.dirname(SESSION_FILE()), { recursive: true });
  if (token) {
    const stored = refreshToken ? JSON.stringify({ access_token: token, refresh_token: refreshToken }) : token;
    fs.writeFileSync(SESSION_FILE(), safeStorage.encryptString(stored));
  } else { try { fs.unlinkSync(SESSION_FILE()); } catch {} }
}
async function authRequest(route, method = "GET", body = null, allowRefresh = true) {
  const base = String(readSettings().authApiUrl || "").trim().replace(/\/$/, "");
  if (!/^https:\/\//i.test(base)) throw new Error("The Aurora Supabase account service URL is missing.");
  const session = readSession();
  const token = session?.access_token || null;
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  let response = await net.fetch(base + route, {
    method, headers, ...(body ? { body: JSON.stringify(body) } : {})
  });

  if (response.status === 401 && allowRefresh && session?.refresh_token && route !== "/v1/refresh") {
    const refreshResponse = await net.fetch(base + "/v1/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refresh_token })
    });
    const refreshed = await refreshResponse.json().catch(() => ({}));
    if (refreshResponse.ok && refreshed.token) {
      saveSessionToken(refreshed.token, refreshed.refreshToken);
      return authRequest(route, method, body, false);
    }
  }

  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.error || `Account service returned ${response.status}.`);
  if (data.token) saveSessionToken(data.token, data.refreshToken);
  return data;
}

let win;
let game = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 700,
    minWidth: 960,
    minHeight: 600,
    frame: false,
    backgroundColor: "#0b1024",
    title: "Aurora Launcher",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, "src", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());

const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);

ipcMain.handle("win:minimize", () => win.minimize());
ipcMain.handle("win:close", () => win.close());

ipcMain.handle("settings:get", () => readSettings());
ipcMain.handle("settings:set", (_e, patch) => writeSettings(patch));

ipcMain.handle("auth:register", async (_e, details) => {
  const data = await authRequest("/v1/register", "POST", details);
  if (data.user?.displayName) writeSettings({ displayName: data.user.displayName });
  return data;
});
ipcMain.handle("auth:verify-email", async (_e, details) => authRequest("/v1/verify-email", "POST", details));
ipcMain.handle("auth:login", async (_e, details) => {
  const data = await authRequest("/v1/login", "POST", details);
  writeSettings({ displayName: data.user.displayName });
  return data.user;
});
ipcMain.handle("auth:me", async () => {
  if (!readSessionToken()) return null;
  try { return (await authRequest("/v1/me")).user; }
  catch (err) { if (/session has expired/i.test(err.message)) saveSessionToken(null); throw err; }
});
ipcMain.handle("auth:forgot", async (_e, email) => authRequest("/v1/forgot-password", "POST", { email }));
ipcMain.handle("auth:resend-verification", async (_e, email) => authRequest("/v1/resend-verification", "POST", { email }));
ipcMain.handle("auth:logout", async () => {
  try { if (readSessionToken()) await authRequest("/v1/logout", "POST", {}); }
  finally { saveSessionToken(null); }
  return true;
});

function findBuildRoot(root, depth = 0) {
  if (depth > 5) return null;
  try {
    const exe = path.join(root, EXE_REL);
    if (fs.existsSync(exe) && fs.existsSync(path.join(root, "Engine"))) return root;
    for (const item of fs.readdirSync(root, { withFileTypes: true })) {
      if (!item.isDirectory() || item.name === "__MACOSX") continue;
      const found = findBuildRoot(path.join(root, item.name), depth + 1);
      if (found) return found;
    }
  } catch {}
  return null;
}

ipcMain.handle("build:install-archive", async () => {
  const picked = await dialog.showOpenDialog(win, { title: "Choose a Fortnite build archive", properties: ["openFile"], filters: [{ name: "Build archives", extensions: ["7z", "zip"] }] });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const archive = picked.filePaths[0];
  const baseName = path.basename(archive, path.extname(archive)).replace(/[^a-z0-9._-]/gi, "_").slice(0, 70) || "FortniteBuild";
  const destination = path.join(app.getPath("userData"), "builds", baseName);
  fs.mkdirSync(destination, { recursive: true });
  send("build:progress", { percent: 0, status: "Preparing extraction…" });
  return await new Promise((resolve) => {
    const child = spawn(sevenZip.path7za, ["x", "-y", "-bsp1", archive, "-o" + destination], { windowsHide: true });
    let output = ""; let settled = false;
    const finish = (result) => { if (!settled) { settled = true; resolve(result); } };
    const consume = (chunk) => {
      output = (output + chunk.toString()).slice(-4000);
      const matches = [...output.matchAll(/(\d{1,3})%/g)];
      if (matches.length) { const percent = Math.min(99, Number(matches[matches.length - 1][1])); send("build:progress", { percent, status: "Extracting archive… " + percent + "%" }); }
    };
    child.stdout.on("data", consume); child.stderr.on("data", consume);
    child.on("error", (err) => finish({ ok: false, reason: "Could not start extractor: " + err.message }));
    child.on("close", (code) => {
      if (code !== 0) return finish({ ok: false, reason: "Extraction failed. Check that the archive is complete and try again." });
      send("build:progress", { percent: 99, status: "Checking extracted files…" });
      const buildPath = findBuildRoot(destination);
      if (!buildPath) return finish({ ok: false, reason: "Extraction finished, but no complete Fortnite build was found. The archive must contain Engine and FortniteGame." });
      writeSettings({ buildPath }); send("build:progress", { percent: 100, status: "Build ready!" });
      finish({ ok: true, buildPath, ...checkBuild(buildPath) });
    });
  });
});

ipcMain.handle("build:pick", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Pick your 28.00 build folder", properties: ["openDirectory"] });
  if (r.canceled || !r.filePaths[0]) return null;
  const buildPath = r.filePaths[0];
  writeSettings({ buildPath });
  return { buildPath, ...checkBuild(buildPath) };
});
ipcMain.handle("build:check", () => { const s = readSettings(); return { buildPath: s.buildPath, ...checkBuild(s.buildPath) }; });
ipcMain.handle("build:open", () => { const s = readSettings(); if (s.buildPath) shell.openPath(s.buildPath); });

ipcMain.handle("backend:ping", async () => {
  const { backendUrl } = readSettings();
  if (!backendUrl) return { ok: false };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try { const res = await net.fetch(backendUrl, { signal: ctrl.signal }); return { ok: res.status < 500, status: res.status }; }
  catch { return { ok: false }; }
  finally { clearTimeout(t); }
});

ipcMain.handle("open:external", (_e, url) => { if (/^https?:\/\//.test(url || "")) shell.openExternal(url); });

ipcMain.handle("game:launch", () => {
  if (game) return { ok: false, reason: "Game's already running." };
  const s = readSettings();
  const b = checkBuild(s.buildPath);
  if (!b.ok) return { ok: false, reason: b.reason };
  const name = (s.displayName || "").trim();
  if (!name) return { ok: false, reason: "Set a display name in Settings first." };

  const args = [
    "-epicapp=Fortnite",
    "-epicenv=Prod",
    "-epiclocale=en-us",
    "-epicportal",
    "-skippatchcheck",
    "-nobe",
    "-fromfl=eac",
    `-AUTH_LOGIN=${name}@aurora.dev`,
    "-AUTH_PASSWORD=aurora",
    "-AUTH_TYPE=epic",
    ...String(s.extraArgs || "").split(/\s+/).filter(Boolean),
  ];

  try {
    game = spawn(b.exe, args, { cwd: path.dirname(b.exe), detached: false, stdio: "ignore" });
  } catch (err) {
    game = null;
    return { ok: false, reason: `Couldn't start the game: ${err.message}` };
  }
  game.on("error", (err) => { game = null; send("game:status", { state: "closed", reason: err.message }); });
  game.on("exit", (code) => { game = null; send("game:status", { state: "closed", code }); });
  send("game:status", { state: "running" });
  if (s.closeOnLaunch) setTimeout(() => win.minimize(), 1500);
  return { ok: true, args };
});

ipcMain.handle("game:stop", () => { if (game) { game.kill(); return true; } return false; });

ipcMain.handle("store:catalog", async () => {
  const url = "https://ssoyhvajztypwgwdjqee.supabase.co/functions/v1/aurora-store";
  const response = await net.fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not load the Aurora catalog.");
  return data;
});
ipcMain.handle("store:submit", async (_e, details) => storeRequest("POST", details));
