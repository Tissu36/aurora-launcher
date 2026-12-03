// Just Aurora · renderer
const api = window.aurora;
const $ = selector => document.querySelector(selector);
const SEASON_ORDER = ["c5s1", "c2s2", "c1s4", "c2s1", "c3s1"];
const SEASON_META = {
  c5s1: { subtitle: "THE BIG BANG IS OVER. WELCOME UNDERGROUND.", description: "Drop into the Underground: a new island, Society strongholds, medallions and a fresh Chapter 5 beginning.", tagline: "UNDERGROUND" },
  c2s2: { subtitle: "THE AGENCY IS WATCHING.", description: "Go covert in the Top Secret era: secret agents, rival factions, high-security bases and The Agency at the centre of the island.", tagline: "TOP SECRET" },
  c1s4: { subtitle: "WHEN WORLDS COLLIDE.", description: "The meteor era brings superheroes, a changing island and the arrival of the superhero showdown.", tagline: "SUPERHEROES" },
  c2s1: { subtitle: "A NEW WORLD. A NEW CHAPTER.", description: "Explore the Chapter 2 island after the black hole: new waters, new landmarks and a fresh start.", tagline: "NEW WORLD" },
  c3s1: { subtitle: "A NEW ISLAND. A FLIPPED WORLD.", description: "Discover the flipped island, snowy peaks and the first days of Chapter 3.", tagline: "FLIPPED" }
};
let seasons = [], settings = {}, selected = "c5s1", build = { ok: false }, gameState = "idle", builds = [];
const seasonArtwork = {};
let toastTimer;
let seasonRequest = 0;
let downloadBusy = false;
let pendingExtraction = null;
let extractionBusy = false;
function toast(message, error = false) {
  const el = $("#toast"); el.textContent = message; el.classList.toggle("err", error); el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 3300);
}
function setChip(id, ok, value) {
  const el = $(id); el.classList.toggle("ok", ok === true); el.classList.toggle("bad", ok === false);
  el.querySelector("b").textContent = value;
}
function currentSeason() { return seasons.find(item => item.id === selected) || seasons[0]; }
function renderHero() {
  const season = currentSeason(); if (!season) return;
  $("#view-play").dataset.season = season.id;
  $("#selected-title").textContent = season.title;
  $("#hero-title").innerHTML = season.title.replace(" · ", "<br/><span class='ice'>") + "</span>";
  const meta = SEASON_META[season.id];
  $("#hero-season").textContent = season.version + " · " + season.short + " · " + meta.tagline;
  $("#season-kicker").textContent = meta.subtitle;
  $("#season-description").textContent = meta.description;
  $("#view-play").dataset.season = season.id;
  const name = String(settings.displayName || "").trim();
  $("#hello").textContent = name ? "Welcome back, " + name + "." : "Set your display name in Settings.";
  renderPlayButton();
}
function renderPlayButton() {
  const button = $("#play"); button.className = "play-btn display";
  if (gameState === "running") { button.textContent = "Stop game"; button.classList.add("ingame"); }
  else if (gameState === "launching") { button.textContent = "Launching…"; button.classList.add("busy"); }
  else if (!build.ok) { button.textContent = "Get a build"; button.classList.add("setup"); }
  else button.textContent = "Play";
}
function renderBuild() {
  $("#build-path").textContent = build.buildPath || "Not installed yet";
  const note = $("#build-note"); note.className = "note";
  if (!build.buildPath) note.textContent = "No folder selection needed. Choose a season and download a PC build below; Aurora will extract and link it automatically.";
  else if (!build.ok) { note.textContent = build.reason; note.classList.add("bad"); }
  else if (build.warning) { note.textContent = build.warning; note.classList.add("warn"); }
  else { note.textContent = "Game executable found."; note.classList.add("ok"); }
  setChip("#chip-build", build.ok, build.ok ? currentSeason().version + " installed" : "Not installed");
  renderPlayButton();
}
async function refreshBuild(request = seasonRequest, seasonId = selected) {
  const nextBuild = await api.checkBuild(seasonId);
  if (request !== seasonRequest || seasonId !== selected) return;
  build = nextBuild;
  renderBuild();
  renderHero();
}
async function pingBackend() {
  const result = await api.pingBackend();
  setChip("#chip-backend", result.ok, result.ok ? "Reachable" : "Offline");
}
function show(view) {
  document.querySelectorAll(".nav").forEach(node => node.classList.toggle("on", node.dataset.view === view));
  document.querySelectorAll(".view").forEach(node => node.classList.toggle("on", node.id === "view-" + view));
}
function renderSeasonCards() {
  $("#season-grid").innerHTML = seasons.map(season => {
    const selectedClass = season.id === selected ? " selected" : "";
    return '<button class="season-card' + selectedClass + '" data-season="' + season.id + '">' +
      '<span class="season-art art-' + season.id + '"' + (seasonArtwork[season.id] ? ' style="background-image:linear-gradient(180deg,transparent,#07101bd9),url(&quot;' + escapeHtml(seasonArtwork[season.id]) + '&quot;)"' : '') + '></span><span class="season-card-copy"><small class="mono">' + season.short + ' · BUILD ' + season.version + '</small><b class="display">' + season.title + '</b><em>' + SEASON_META[season.id].tagline + '</em></span>' +
      '<span class="season-check">✓</span></button>';
  }).join("");
}
function renderRecommended() {
  const button = $("#install-recommended");
  const label = $("#recommended-label");
  if (!button || !label) return;
  const recommended = builds.filter(item => item.available && item.downloadUrl)
    .sort((a, b) => String(b.version).localeCompare(String(a.version), undefined, { numeric: true, sensitivity: "base" }))[0];
  if (!recommended) {
    button.disabled = true;
    button.removeAttribute("data-download");
    label.textContent = builds.length ? "No direct download is currently available for this season." : "Waiting for the season catalogue…";
    button.textContent = "No build available";
    return;
  }
  button.disabled = false;
  button.dataset.download = recommended.downloadUrl;
  button.dataset.version = recommended.version;
  button.dataset.size = String(recommended.size || 0);
  label.textContent = "Recommended PC build · " + recommended.version + (recommended.size ? " · " + (recommended.size / 1024 / 1024 / 1024).toFixed(1) + " GB" : "");
  button.textContent = "Install " + recommended.version + " automatically";
}
function renderFortForge() {
  const root = $("#fortforge-list");
  if (!builds.length) { root.innerHTML = '<p class="muted">No PC builds returned for this season. Open FortForge to check the archive.</p>'; return; }
  root.innerHTML = builds.map(item => {
    const size = item.size ? (item.size / 1024 / 1024 / 1024).toFixed(1) + " GB" : "Size unknown";
    return '<div class="build-row"><div><b class="mono">' + escapeHtml(item.version) + '</b><small>' + size + (item.available ? " · available" : " · link may be offline") + '</small></div><div class="build-actions"><button class="btn btn-ghost" data-download="' + escapeHtml(item.downloadUrl) + '" data-version="' + escapeHtml(item.version) + '" data-size="' + Number(item.size || 0) + '" data-available="' + (item.available && item.downloadUrl ? "true" : "false") + '" ' + (item.available && item.downloadUrl ? "" : "disabled") + '>Download &amp; Install ↓</button><button class="btn btn-ghost" data-open-build="' + escapeHtml(item.sourceUrl || "") + '">Build details ↗</button></div></div>';
  }).join("");
}
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch])); }
async function downloadBuild(url, version, expectedBytes = 0) {
  if (downloadBusy) return;
  downloadBusy = true;
  const downloadSeasonId = selected;
  const panel = $("#download-panel");
  panel.hidden = false;
  $("#download-title").textContent = "Starting " + version + "…";
  $("#download-percent").textContent = "0%";
  $("#download-progress").style.width = "0%";
  $("#download-detail").textContent = "Aurora is saving the build in its managed installation folder.";
  document.querySelectorAll("[data-download]").forEach(button => button.disabled = true);
  try {
    const result = await api.startDownload(url, version, expectedBytes);
    if (result.ok) {
      $("#download-title").textContent = "Download complete";
      $("#download-percent").textContent = "100%";
      $("#download-progress").style.width = "100%";
      $("#download-detail").textContent = "Download verified. Preparing automatic installation…";
      toast("Download verified. Preparing automatic extraction…");
      await offerExtraction(result.path, downloadSeasonId);
    } else {
      $("#download-title").textContent = result.cancelled ? "Download cancelled" : "Download failed";
      $("#download-detail").textContent = result.error || "The download could not be completed.";
      toast(result.error || "Download failed.", true);
    }
  } catch (error) {
    $("#download-title").textContent = "Download failed";
    $("#download-detail").textContent = error.message || "The download could not be completed.";
    toast(error.message || "Download failed.", true);
  } finally {
    downloadBusy = false;
    document.querySelectorAll("[data-download]").forEach(button => { button.disabled = button.dataset.available !== "true"; });
  }
}

async function offerExtraction(archivePath, seasonId = selected) {
  const prepared = await api.prepareExtract(archivePath, seasonId);
  if (!prepared.ok) { toast(prepared.error || "Could not prepare extraction.", true); return; }
  pendingExtraction = prepared;
  $("#extract-season").textContent = "Season: " + prepared.seasonTitle + " · " + formatBytes(prepared.archiveBytes);
  $("#extract-progress").hidden = true;
  $("#extract-confirm").disabled = false;
  $("#extract-confirm").textContent = "Installing…";
  $("#extract-cancel").textContent = "Cancel";
  $("#extract-dialog").showModal();
  // Start extraction immediately: downloading a build is the only setup action users need.
  await confirmExtraction();
}
async function confirmExtraction() {
  if (!pendingExtraction || extractionBusy) return;
  const task = pendingExtraction;
  extractionBusy = true;
  $("#extract-confirm").disabled = true;
  $("#extract-cancel").textContent = "Cancel extraction";
  $("#extract-progress").hidden = false;
  $("#extract-status").textContent = "Starting extractor…";
  $("#extract-percent").textContent = "0%";
  $("#extract-bar").style.width = "0%";
  const result = await api.extractBuild(task.archivePath, task.destination, task.seasonId);
  extractionBusy = false;
  if (result.ok) {
    pendingExtraction = null;
    if (selected === result.seasonId) { build = result; renderBuild(); renderHero(); }
    $("#extract-dialog").close();
    toast("Fortnite build extracted, verified, and linked!");
    return;
  }
  if (result.cancelled) {
    $("#extract-status").textContent = "Extraction cancelled";
    $("#extract-confirm").disabled = false;
    $("#extract-confirm").textContent = "Try again";
    $("#extract-cancel").textContent = "Close";
    toast("Extraction cancelled.", true);
    return;
  }
  $("#extract-status").textContent = "Extraction failed";
  $("#extract-confirm").disabled = false;
  $("#extract-confirm").textContent = "Try again";
  $("#extract-cancel").textContent = "Close";
  toast(result.error || "Extraction failed.", true);
}
function updateArchiveProgress(data) {
  if (!data) return;
  $("#extract-status").textContent = data.detail || (data.state === "verifying" ? "Checking Fortnite files…" : "Extracting…");
  if (data.percent !== null && data.percent !== undefined) {
    $("#extract-percent").textContent = data.percent + "%";
    $("#extract-bar").style.width = data.percent + "%";
  } else $("#extract-percent").textContent = "Working…";
}

function updateDownloadProgress(data) {
  if (!data) return;
  if (data.state === "starting") $("#download-title").textContent = "Connecting to build host…";
  if (data.state === "downloading") {
    $("#download-title").textContent = "Downloading build…";
    if (data.percent !== null && data.percent !== undefined) {
      $("#download-percent").textContent = data.percent + "%";
      $("#download-progress").style.width = data.percent + "%";
    } else $("#download-percent").textContent = formatBytes(data.received) + " received";
    $("#download-detail").textContent = formatBytes(data.received) + (data.total ? " of " + formatBytes(data.total) : "") + " · Aurora managed storage";
  }
  if (data.state === "complete") {
    $("#download-title").textContent = "Download complete";
    if (data.percent !== 100) return;
    $("#download-percent").textContent = "100%";
    $("#download-progress").style.width = "100%";
    $("#download-detail").textContent = "File verified. Aurora is preparing automatic installation.";
  }
  if (data.state === "cancelled" || data.state === "error") {
    $("#download-title").textContent = data.state === "cancelled" ? "Download cancelled" : "Download failed";
    $("#download-detail").textContent = data.error || "The download stopped.";
  }
}
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return value.toFixed(unit ? 1 : 0) + " " + units[unit];
}

async function loadFortForge(request = seasonRequest, seasonId = selected) {
  $("#fortforge-list").innerHTML = '<p class="muted">Checking FortForge for PC builds…</p>';
  const result = await api.listFortForgeBuilds(seasonId);
  if (request !== seasonRequest || seasonId !== selected) return;
  if (!result.ok) { builds = []; $("#fortforge-list").innerHTML = '<p class="note bad">' + escapeHtml(result.error) + '</p>'; renderRecommended(); return; }
  builds = result.builds || [];
  const image = builds.find(item => item.thumbnail && /^https:\/\//i.test(item.thumbnail));
  if (image) seasonArtwork[seasonId] = image.thumbnail;
  renderSeasonCards();
  renderRecommended();
  renderFortForge();
}
async function selectSeason(id) {
  if (!SEASON_ORDER.includes(id) || id === selected) return;
  const request = ++seasonRequest;
  selected = id;
  build = { ok: false };
  builds = [];
  renderSeasonCards();
  renderHero();
  renderBuild();
  $("#fortforge-list").innerHTML = '<p class="muted">Loading builds for ' + escapeHtml(id.toUpperCase()) + '…</p>';
  try {
    settings = await api.setSettings({ activeSeason: id });
    if (request !== seasonRequest || selected !== id) return;
    await Promise.all([refreshBuild(request, id), loadFortForge(request, id)]);
  } catch (error) {
    if (request === seasonRequest) toast(error.message || "Couldn't switch season.", true);
  }
}
async function onPlay() {
  if (gameState === "running") { await api.stop(); return; }
  if (!build.ok) { show("library"); return; }
  if (!String(settings.displayName || "").trim()) { show("settings"); $("#s-name").focus(); return toast("Set a display name first.", true); }
  gameState = "launching"; renderPlayButton();
  const result = await api.launch(selected);
  if (!result.ok) { gameState = "idle"; renderPlayButton(); toast(result.reason, true); }
}
function snow() {
  const root = $(".snow"); let html = "";
  for (let i = 0; i < 34; i++) {
    const r = Math.random, size = 1 + r() * 3;
    html += '<i style="left:' + r()*100 + '%;top:' + r()*70 + '%;width:' + size + 'px;height:' + size + 'px;animation-duration:' + (12+r()*18) + 's;animation-delay:' + (-r()*25) + 's;--dx:' + ((r()-.5)*120) + 'px;--o:' + (.2+r()*.5) + '"></i>';
  }
  root.innerHTML = html;
}
async function saveSettings() {
  settings = await api.setSettings({
    displayName: $("#s-name").value.trim(),
    backendUrl: $("#s-backend").value.trim(),
    websiteUrl: $("#s-site").value.trim(),
    closeOnLaunch: $("#s-close").checked
  });
  renderHero(); pingBackend(); toast("Settings saved.");
}
async function init() {
  snow();
  $("#min").onclick = () => api.minimize(); $("#close").onclick = () => api.close();
  $("#zoom-in").onclick = () => api.zoom("in");
  $("#zoom-out").onclick = () => api.zoom("out");
  $("#zoom-reset").onclick = () => api.zoom("reset");
  document.querySelectorAll(".nav").forEach(node => node.addEventListener("click", () => show(node.dataset.view)));
  $("#play").onclick = onPlay;
  $("#refresh-builds").onclick = loadFortForge;
  $("#install-recommended").onclick = () => { const button = $("#install-recommended"); if (!button.disabled && button.dataset.download) downloadBuild(button.dataset.download, button.dataset.version || "recommended build", Number(button.dataset.size || 0)); };
  $("#season-grid").addEventListener("click", event => {
    const card = event.target.closest("[data-season]"); if (card) selectSeason(card.dataset.season);
  });
  $("#fortforge-list").addEventListener("click", event => {
    const source = event.target.closest("[data-open-build]");
    if (source && source.dataset.openBuild) { api.openFortForge(source.dataset.openBuild); return; }
    const button = event.target.closest("[data-download]");
    if (button && !button.disabled) downloadBuild(button.dataset.download, button.dataset.version || "build", Number(button.dataset.size || 0));
  });
  $("#save-settings").onclick = saveSettings;
  $("#cancel-download").onclick = () => api.cancelDownload();
  $("#extract-confirm").onclick = confirmExtraction;
  $("#extract-cancel").onclick = async () => {
    if (extractionBusy) { await api.cancelExtract(); return; }
    pendingExtraction = null;
    $("#extract-dialog").close();
  };
  api.onArchiveProgress(updateArchiveProgress);
  api.onDownloadProgress(updateDownloadProgress);
  $("#open-site")?.addEventListener("click", () => api.openExternal(settings.websiteUrl));
  api.onGameStatus(data => {
    if (data.state === "running") { gameState = "running"; toast("Game process started. Server compatibility is separate."); }
    if (data.state === "closed") { gameState = "idle"; if (data.reason) toast(data.reason, true); }
    renderPlayButton();
  });
  settings = await api.getSettings(); selected = SEASON_ORDER.includes(settings.activeSeason) ? settings.activeSeason : "c5s1";
  $("#s-name").value = settings.displayName || ""; $("#s-backend").value = settings.backendUrl || "";
  $("#s-site").value = settings.websiteUrl || ""; $("#s-close").checked = !!settings.closeOnLaunch;
  seasons = await api.listSeasons(); renderSeasonCards(); renderHero();
  await refreshBuild(); await loadFortForge(); if (!build.ok) show("library"); pingBackend();
  setInterval(pingBackend, 30000);
}
init().catch(error => toast(error.message || "Launcher failed to initialise.", true));
