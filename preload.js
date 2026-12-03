const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("aurora", {
  minimize: () => ipcRenderer.invoke("win:minimize"),
  close: () => ipcRenderer.invoke("win:close"),
  zoom: direction => ipcRenderer.invoke("win:zoom", direction),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: patch => ipcRenderer.invoke("settings:set", patch),
  listSeasons: () => ipcRenderer.invoke("seasons:list"),
  pickBuild: seasonId => ipcRenderer.invoke("build:pick", seasonId),
  checkBuild: seasonId => ipcRenderer.invoke("build:check", seasonId),
  openBuild: seasonId => ipcRenderer.invoke("build:open", seasonId),
  listFortForgeBuilds: seasonId => ipcRenderer.invoke("fortforge:list", seasonId),
  openFortForge: url => ipcRenderer.invoke("fortforge:open", url),
  startDownload: (url, version, expectedBytes) => ipcRenderer.invoke("download:start", { url, version, expectedBytes }),
  cancelDownload: () => ipcRenderer.invoke("download:cancel"),
  onDownloadProgress: fn => ipcRenderer.on("download:progress", (_event, data) => fn(data)),
  pingBackend: () => ipcRenderer.invoke("backend:ping"),
  openExternal: url => ipcRenderer.invoke("open:external", url),
  launch: seasonId => ipcRenderer.invoke("game:launch", seasonId),
  stop: () => ipcRenderer.invoke("game:stop"),
  onGameStatus: fn => ipcRenderer.on("game:status", (_event, data) => fn(data))
});
