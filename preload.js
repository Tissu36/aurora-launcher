const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aurora", {
  minimize: () => ipcRenderer.invoke("win:minimize"),
  close: () => ipcRenderer.invoke("win:close"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (patch) => ipcRenderer.invoke("settings:set", patch),
  registerAccount: (details) => ipcRenderer.invoke("auth:register", details),
  loginAccount: (details) => ipcRenderer.invoke("auth:login", details),
  verifyEmail: (details) => ipcRenderer.invoke("auth:verify-email", details),
  getAccount: () => ipcRenderer.invoke("auth:me"),
  logoutAccount: () => ipcRenderer.invoke("auth:logout"),
  requestPasswordReset: (email) => ipcRenderer.invoke("auth:forgot", email),
  resendVerification: (email) => ipcRenderer.invoke("auth:resend-verification", email),
  pickBuild: () => ipcRenderer.invoke("build:pick"),
  checkBuild: () => ipcRenderer.invoke("build:check"),
  openBuild: () => ipcRenderer.invoke("build:open"),
  pingBackend: () => ipcRenderer.invoke("backend:ping"),
  openExternal: (url) => ipcRenderer.invoke("open:external", url),
  launch: () => ipcRenderer.invoke("game:launch"),
  stop: () => ipcRenderer.invoke("game:stop"),
  onGameStatus: (fn) => ipcRenderer.on("game:status", (_e, d) => fn(d)),
});
