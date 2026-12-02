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
  else if (!build.ok) { button.textContent = "Link build"; button.classList.add("setup"); }
  else button.textContent = "Play";
}
function renderBuild() {
  $("#build-path").textContent = build.buildPath || "No local folder linked";
  const note = $("#build-note"); note.className = "note";
  if (!build.buildPath) note.textContent = "Link the extracted folder for this season.";
  else if (!build.ok) { note.textContent = build.reason; note.classList.add("bad"); }
  else if (build.warning) { note.textContent = build.warning; note.classList.add("warn"); }
  else { note.textContent = "Game executable found."; note.classList.add("ok"); }
  setChip("#chip-build", build.ok, build.ok ? currentSeason().version + " linked" : build.buildPath ? "Folder invalid" : "Not linked");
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
function renderFortForge() {
  const root = $("#fortforge-list");
  if (!builds.length) { root.innerHTML = '<p class="muted">No PC builds returned for this season. Open FortForge to check the archive.</p>'; return; }
  root.innerHTML = builds.map(item => {
    const size = item.size ? (item.size / 1024 / 1024 / 1024).toFixed(1) + " GB" : "Size unknown";
    return '<div class="build-row"><div><b class="mono">' + escapeHtml(item.version) + '</b><small>' + size + (item.available ? " · listed" : " · link may be offline") + '</small></div><button class="btn btn-ghost" data-download="' + escapeHtml(item.downloadUrl) + '">Open download ↗</button></div>';
  }).join("");
}
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch])); }
async function loadFortForge(request = seasonRequest, seasonId = selected) {
  $("#fortforge-list").innerHTML = '<p class="muted">Checking FortForge for PC builds…</p>';
  const result = await api.listFortForgeBuilds(seasonId);
  if (request !== seasonRequest || seasonId !== selected) return;
  if (!result.ok) { builds = []; $("#fortforge-list").innerHTML = '<p class="note bad">' + escapeHtml(result.error) + '</p>'; return; }
  builds = result.builds || [];
  const image = builds.find(item => item.thumbnail && /^https:\/\//i.test(item.thumbnail));
  if (image) seasonArtwork[seasonId] = image.thumbnail;
  renderSeasonCards();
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
async function pickBuild() {
  const seasonId = selected;
  const result = await api.pickBuild(seasonId); if (!result || seasonId !== selected) return;
  build = result; renderBuild();
  toast(result.ok ? "Local build linked to " + currentSeason().short : result.reason, !result.ok);
}
async function onPlay() {
  if (gameState === "running") { await api.stop(); return; }
  if (!build.ok) { show("library"); return toast("Link a valid extracted build folder first.", true); }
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
  document.querySelectorAll(".nav").forEach(node => node.addEventListener("click", () => show(node.dataset.view)));
  $("#play").onclick = onPlay; $("#pick").onclick = pickBuild;
  $("#open-folder").onclick = () => build.buildPath ? api.openBuild(selected) : toast("No folder linked for this season.", true);
  $("#refresh-builds").onclick = loadFortForge;
  $("#season-grid").addEventListener("click", event => {
    const card = event.target.closest("[data-season]"); if (card) selectSeason(card.dataset.season);
  });
  $("#fortforge-list").addEventListener("click", event => {
    const button = event.target.closest("[data-download]"); if (button) api.openFortForge(button.dataset.download);
  });
  $("#save-settings").onclick = saveSettings;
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
  await refreshBuild(); await loadFortForge(); pingBackend();
  setInterval(pingBackend, 30000);
}
init().catch(error => toast(error.message || "Launcher failed to initialise.", true));
