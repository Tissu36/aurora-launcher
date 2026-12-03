const fs = require("fs");
const path = require("path");
const active = new Map();
const MAX_BYTES = 100 * 1024 * 1024 * 1024;

function safeName(value) {
  return String(value || "aurora-build").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/[. ]+$/g, "").slice(0, 100) || "aurora-build";
}
function isPublicHttps(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "0.0.0.0") return false;
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch { return false; }
}
function isFortForgeHost(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "fortforge.co.uk" || host.endsWith(".fortforge.co.uk"));
  } catch { return false; }
}
function registerDownloadHandlers({ ipcMain, net, app }) {
  ipcMain.handle("download:start", async (event, payload = {}) => {
    const rawUrl = String(payload.url || "");
    const version = safeName(payload.version || "build");
    const expectedBytes = Number(payload.expectedBytes || 0);
    if (!isFortForgeHost(rawUrl)) return { ok: false, error: "This build link is not a valid secure FortForge link." };
    if (active.size) return { ok: false, error: "A build download is already running." };
    const id = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8);
    const controller = new AbortController();
    active.set(id, controller);
    const send = data => { if (!event.sender.isDestroyed()) event.sender.send("download:progress", { id, ...data }); };
    let outputPath = "";
    try {
      send({ state: "starting", received: 0, total: 0, percent: 0 });
      let response = await net.fetch(rawUrl, { signal: controller.signal, headers: { Accept: "application/json,application/octet-stream,*/*" } });
      if (!response.ok) throw new Error("FortForge returned HTTP " + response.status + ". Try the Build details page in your browser.");
      if (!isPublicHttps(response.url || rawUrl)) throw new Error("FortForge redirected to an insecure or unsupported address.");
      let resolvedExpectedBytes = expectedBytes;
      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("application/json") || /\/api\/v1\/builds\/[^/]+\/download(?:\?|$)/i.test(rawUrl)) {
        let linkData;
        try { linkData = await response.json(); } catch { throw new Error("FortForge returned an unreadable download response. Try Build details in your browser."); }
        const directUrl = linkData.url || linkData.download_url || linkData.downloadUrl || linkData.file_url;
        if (!directUrl || !isPublicHttps(directUrl)) throw new Error("FortForge did not provide a valid secure file link for this build.");
        const size = Number(linkData.file_size_bytes || linkData.size_bytes || 0);
        if (size > 0) resolvedExpectedBytes = size;
        response = await net.fetch(directUrl, { signal: controller.signal, headers: { Accept: "application/octet-stream,*/*" } });
        if (!response.ok) throw new Error("The file server returned HTTP " + response.status + ". Try the Build details page in your browser.");
        if (!isPublicHttps(response.url || directUrl)) throw new Error("The file server redirected to an insecure or unsupported address.");
      }
      const finalType = String(response.headers.get("content-type") || "").toLowerCase();
      if (finalType.includes("text/html")) throw new Error("The server returned a web page instead of the build file. Open Build details and check whether this build is still downloadable.");
      const total = Number(response.headers.get("content-length") || 0);
      if (total > MAX_BYTES || resolvedExpectedBytes > MAX_BYTES) throw new Error("The advertised file is larger than the 100 GB safety limit.");
      if (resolvedExpectedBytes > 0 && total > 0 && total !== resolvedExpectedBytes) throw new Error("The server file size does not match the build catalogue. The download was stopped.");
      if (!response.body) throw new Error("The server did not provide a downloadable file.");
      const disposition = response.headers.get("content-disposition") || "";
      const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
      let filename = match ? decodeURIComponent(match[1].replace(/^"|"$/g, "")) : "";
      if (!filename) { try { filename = path.basename(new URL(response.url || rawUrl).pathname); } catch {} }
      filename = safeName(path.basename(filename || ("Fortnite-" + version + ".7z")));
      if (!path.extname(filename)) filename += ".7z";
      const folder = path.join(app.getPath("downloads"), "Just Aurora", "Builds");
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
          send({ state: "downloading", received, total, percent: total ? Math.min(99, Math.floor(received / total * 100)) : null });
        }
      } finally { await file.close(); reader.releaseLock(); }
      if (total > 0 && received !== total) throw new Error("The connection ended early. Received " + received + " of " + total + " bytes; the incomplete file was removed.");
      if (resolvedExpectedBytes > 0 && received !== resolvedExpectedBytes) throw new Error("The download is incomplete. Received " + received + " of " + resolvedExpectedBytes + " expected bytes; the incomplete file was removed.");
      if (!received) throw new Error("The server returned an empty file. Nothing was saved.");
      send({ state: "complete", received, total: total || resolvedExpectedBytes, percent: 100, path: outputPath });
      return { ok: true, path: outputPath, bytes: received };
    } catch (error) {
      if (outputPath) await fs.promises.rm(outputPath, { force: true }).catch(() => {});
      const cancelled = controller.signal.aborted;
      const message = cancelled ? "Download cancelled." : (error.message || "Download failed.");
      send({ state: cancelled ? "cancelled" : "error", error: message });
      return { ok: false, cancelled, error: message };
    } finally { active.delete(id); }
  });
  ipcMain.handle("download:cancel", () => { for (const controller of active.values()) controller.abort(); return active.size > 0; });
}
module.exports = { registerDownloadHandlers };
