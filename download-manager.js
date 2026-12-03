const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");

const active = new Map();
const MAX_BYTES = 100 * 1024 * 1024 * 1024;

function safeName(value) {
  return String(value || "aurora-build")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 100) || "aurora-build";
}
function isPublicHttps(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "::1") return false;
    if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch { return false; }
}
function isFortForgeHost(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "fortforge.co.uk" || host.endsWith(".fortforge.co.uk");
  } catch { return false; }
}
function registerDownloadHandlers({ ipcMain, net, app, BrowserWindow }) {
  ipcMain.handle("download:start", async (event, payload = {}) => {
    const rawUrl = String(payload.url || "");
    const version = safeName(payload.version || "build");
    const expectedBytes = Number(payload.expectedBytes || 0);
    if (!isFortForgeHost(rawUrl)) return { ok: false, error: "Only secure FortForge build links are accepted." };
    if (active.size) return { ok: false, error: "A build download is already running." };

    const id = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8);
    const controller = new AbortController();
    active.set(id, controller);
    const send = data => { if (!event.sender.isDestroyed()) event.sender.send("download:progress", { id, ...data }); };
    let outputPath = "";
    try {
      send({ state: "starting", received: 0, total: 0, percent: 0 });
      let response = await net.fetch(rawUrl, { signal: controller.signal, headers: { Accept: "application/json,application/octet-stream,*/*" } });
      if (!response.ok) throw new Error("FortForge returned HTTP " + response.status + " while preparing this build.");
      if (!isFortForgeHost(response.url || rawUrl)) throw new Error("FortForge redirected to an unexpected address.");

      let resolvedExpectedBytes = expectedBytes;
      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("application/json") || /\/api\/v1\/builds\/[^/]+\/download(?:\?|$)/i.test(rawUrl)) {
        let linkData;
        try { linkData = await response.json(); }
        catch { throw new Error("FortForge did not return a valid download-link response."); }
        if (!linkData.url || !isFortForgeHost(linkData.url)) throw new Error("FortForge did not provide a valid direct file link for this version.");
        if (Number(linkData.file_size_bytes) > 0) resolvedExpectedBytes = Number(linkData.file_size_bytes);
        response = await net.fetch(linkData.url, { signal: controller.signal, headers: { Accept: "application/octet-stream,*/*" } });
        if (!response.ok) throw new Error("The file host returned HTTP " + response.status + ".");
        if (!isPublicHttps(response.url || linkData.url)) throw new Error("The file host redirected to an unsupported or insecure address.");
      }

      const total = Number(response.headers.get("content-length") || 0);
      if (total > MAX_BYTES || resolvedExpectedBytes > MAX_BYTES) throw new Error("The advertised file is larger than the 100 GB safety limit.");
      if (resolvedExpectedBytes > 0 && total > 0 && total !== resolvedExpectedBytes) throw new Error("The server file size does not match the build catalogue. The download was stopped.");
      if (!response.body) throw new Error("The server did not provide a downloadable file.");

      const disposition = response.headers.get("content-disposition") || "";
      const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
      let filename = match ? decodeURIComponent(match[1].replace(/^"|"$/g, "")) : "";
      if (!filename) {
        try { filename = path.basename(new URL(response.url || rawUrl).pathname); } catch {}
      }
      filename = safeName(path.basename(filename || ("Fortnite-" + version + ".7z")));
      if (!path.extname(filename)) filename += ".7z";
      const folder = path.join(app.getPath("downloads"), "Aurora Builds");
      await fs.promises.mkdir(folder, { recursive: true });
      outputPath = path.join(folder, filename);
      if (fs.existsSync(outputPath)) outputPath = path.join(folder, path.basename(filename, path.extname(filename)) + "-" + Date.now() + path.extname(filename));

      const file = await fs.promises.open(outputPath, "wx");
      const reader = response.body.getReader();
      let received = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (controller.signal.aborted) throw new Error("Download cancelled.");
          received += value.byteLength;
          if (received > MAX_BYTES) throw new Error("Download exceeded the 100 GB safety limit.");
          const chunk = Buffer.from(value);
          let offset = 0;
          while (offset < chunk.length) {
            const result = await file.write(chunk, offset, chunk.length - offset, null);
            if (!result.bytesWritten) throw new Error("The downloaded file could not be written to disk.");
            offset += result.bytesWritten;
          }
          send({ state: "downloading", received, total, percent: total ? Math.min(100, Math.round(received / total * 100)) : null });
        }
      } finally {
        await file.close();
        reader.releaseLock();
      }
      if (total > 0 && received !== total) throw new Error("The connection ended early. Received " + received + " of " + total + " bytes; the incomplete file was removed.");
      if (resolvedExpectedBytes > 0 && received !== resolvedExpectedBytes) throw new Error("The download is incomplete. Received " + received + " of " + resolvedExpectedBytes + " expected bytes; the incomplete file was removed.");
      if (received === 0) throw new Error("The server returned an empty file. Nothing was saved.");
      send({ state: "complete", received, total: total || resolvedExpectedBytes, percent: 100, path: outputPath });
      return { ok: true, path: outputPath, bytes: received };
    } catch (error) {
      if (outputPath) await fs.promises.rm(outputPath, { force: true }).catch(() => {});
      const cancelled = controller.signal.aborted;
      send({ state: cancelled ? "cancelled" : "error", error: cancelled ? "Download cancelled." : (error.message || "Download failed.") });
      return { ok: false, cancelled, error: cancelled ? "Download cancelled." : (error.message || "Download failed.") };
    } finally {
      active.delete(id);
    }
  });
  ipcMain.handle("download:cancel", () => {
    for (const controller of active.values()) controller.abort();
    return active.size > 0;
  });
}
module.exports = { registerDownloadHandlers };
