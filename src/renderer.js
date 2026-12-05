// Aurora Launcher · UI. Made by Whykrushy · Aur Krushy
const api = window.aurora;
const $ = (s) => document.querySelector(s);
let settings = {};
let build = { ok: false };
let gameState = "idle"; // idle | launching | running
let account = null;
let authMode = "login";
let awaitingVerification = false;

let toastT;
function toast(msg, err) {
  const t = $("#toast"); t.textContent = msg; t.classList.toggle("err", !!err); t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3200);
}

function setChip(id, ok, text) {
  const c = $(id); c.classList.toggle("ok", ok === true); c.classList.toggle("bad", ok === false);
  c.querySelector("b").textContent = text;
}

function renderPlay() {
  const btn = $("#play");
  btn.className = "play-btn display";
  if (gameState === "running") { btn.textContent = "In game · Stop"; btn.classList.add("ingame"); }
  else if (gameState === "launching") { btn.textContent = "Launching…"; btn.classList.add("busy"); }
  else if (!build.ok) { btn.textContent = "Set build folder"; btn.classList.add("setup"); }
  else btn.textContent = "Play";
  const name = (settings.displayName || "").trim();
  $("#hello").innerHTML = name ? `Ready up, <b></b>.` : "Set your name in Settings.";
  if (name) $("#hello b").textContent = name;
}

function renderBuild() {
  $("#build-path").textContent = build.buildPath || "No folder picked";
  const note = $("#build-note");
  note.className = "note";
  if (!build.buildPath) note.textContent = "";
  else if (!build.ok) { note.textContent = build.reason; note.classList.add("bad"); }
  else if (build.warning) { note.textContent = build.warning; note.classList.add("warn"); }
  else { note.textContent = "Build found. You're good."; note.classList.add("ok"); }
  setChip("#chip-build", build.ok ? true : false, build.ok ? "28.00 found" : build.buildPath ? "Not found" : "Not set");
  renderPlay();
}

async function pingBackend() {
  const r = await api.pingBackend();
  setChip("#chip-backend", r.ok, r.ok ? "Online" : "Offline");
}

function renderAccount() {
  const signed = !!account;
  $("#account-signed").hidden = !signed;
  $("#account-guest").hidden = signed;
  if (signed) {
    $("#account-display-name").textContent = account.displayName || "Aurora Player";
    $("#account-email").textContent = account.email || "";
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === "register";
  if (!awaitingVerification) $("#auth-verify-wrap").hidden = true;
  $("#auth-tab-login").classList.toggle("active", !register);
  $("#auth-tab-register").classList.toggle("active", register);
  $("#auth-name-wrap").hidden = !register;
  $("#auth-password").autocomplete = register ? "new-password" : "current-password";
  $("#auth-submit").textContent = register ? "Create account" : "Log in";
  $("#auth-intro").textContent = register
    ? "Create your Aurora ID. Use a password you do not use on other sites."
    : "Log in to sync your Aurora account and future purchases.";
  $("#auth-status").textContent = settings.authApiUrl
    ? "Your account service is configured. You can log in or create an account."
    : "Aurora’s Supabase account service is being prepared. Please try again shortly.";
}

async function submitAuth(event) {
  event.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const displayName = $("#auth-name").value.trim();
  if (authMode === "register" && (displayName.length < 2 || displayName.length > 24)) {
    return toast("Display name must be 2–24 characters.", true);
  }
  if (password.length < 10 || password.length > 128) return toast("Password must be 10–128 characters.", true);
  if (!settings.authApiUrl) {
    show("settings");
    $("#s-auth-api").focus();
    return toast("Set up the account API URL in Settings first.", true);
  }
  const button = $("#auth-submit");
  button.disabled = true;
  button.textContent = authMode === "register" ? "Creating…" : "Logging in…";
  $("#auth-status").textContent = "Connecting securely to Aurora…";
  try {
    const details = { email, password, ...(authMode === "register" ? { displayName } : {}) };
    const result = authMode === "register" ? await api.registerAccount(details) : await api.loginAccount(details);
    $("#auth-password").value = "";
    if (authMode === "register" && result.verificationRequired) {
      account = null;
      awaitingVerification = true;
      $("#auth-verify-wrap").hidden = false;
      $("#auth-status").textContent = `We sent a verification email to ${result.email}. Enter the 6-digit code from that email here.`;
      toast("Check your email for the Aurora code.");
    } else {
      account = result.user || result;
      settings = await api.getSettings();
      renderAccount(); renderPlay();
      toast("Logged in to Aurora.");
      $("#auth-status").textContent = "Account connected.";
    }
  } catch (err) {
    $("#auth-status").textContent = err.message || "Could not connect to the account service.";
    toast($("#auth-status").textContent, true);
  } finally {
    button.disabled = false;
    button.textContent = authMode === "register" ? "Create account" : "Log in";
  }
}

async function verifyEmailCode() {
  const email = $("#auth-email").value.trim();
  const token = $("#auth-verify-code").value.trim();
  if (!email) return toast("Enter your account email first.", true);
  if (!/^\d{6}$/.test(token)) return toast("Enter the 6-digit code from your email.", true);
  const button = $("#auth-verify-submit");
  button.disabled = true;
  button.textContent = "Verifying…";
  try {
    const result = await api.verifyEmail({ email, token });
    awaitingVerification = false;
    $("#auth-verify-wrap").hidden = true;
    account = result.user;
    settings = await api.getSettings();
    renderAccount(); renderPlay();
    $("#auth-status").textContent = "Email verified. Your Aurora account is connected.";
    toast("Aurora account verified.");
  } catch (err) {
    $("#auth-status").textContent = err.message || "Could not verify that code.";
    toast($("#auth-status").textContent, true);
  } finally {
    button.disabled = false;
    button.textContent = "Verify email";
  }
}

async function requestPasswordReset() {
  const email = $("#auth-email").value.trim();
  if (!email) return toast("Enter your account email first.", true);
  try { await api.requestPasswordReset(email); $("#auth-status").textContent = "If a verified account exists, a password-reset link has been sent."; toast("Check your email for a reset link."); }
  catch (err) { $("#auth-status").textContent = err.message; toast(err.message, true); }
}

async function resendVerification() {
  const email = $("#auth-email").value.trim();
  if (!email) return toast("Enter your account email first.", true);
  try { await api.resendVerification(email); $("#auth-status").textContent = "If your account needs verification, a new link has been sent."; toast("Check your email."); }
  catch (err) { $("#auth-status").textContent = err.message; toast(err.message, true); }
}

async function logoutAccount() {
  try {
    await api.logoutAccount();
    account = null;
    renderAccount();
    toast("Logged out.");
  } catch (err) { toast(err.message || "Could not log out.", true); }
}

function show(view) {
  document.querySelectorAll(".nav").forEach((n) => n.classList.toggle("on", n.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === `view-${view}`));
}

async function installArchive() {
  const button = $("#install-archive");
  button.disabled = true;
  button.textContent = "Installing…";
  $("#install-progress").hidden = false;
  $("#install-progress-fill").style.width = "0%";
  $("#install-progress-label").textContent = "Choose your .7z or .zip archive…";
  try {
    const result = await api.installBuildArchive();
    if (!result) { $("#install-progress").hidden = true; return; }
    build = result; renderBuild();
    if (!result.ok) { $("#install-progress-label").textContent = result.reason; toast(result.reason, true); }
    else { $("#install-progress-fill").style.width = "100%"; $("#install-progress-label").textContent = "Build extracted and verified."; toast("Fortnite build installed and ready."); }
  } catch (err) { $("#install-progress-label").textContent = err.message; toast(err.message, true); }
  finally { button.disabled = false; button.textContent = "Install from .7z / .zip"; }
}

async function pick() {
  const r = await api.pickBuild();
  if (!r) return;
  build = r; renderBuild();
  toast(r.ok ? "Build linked." : r.reason, !r.ok);
}

async function onPlay() {
  if (gameState === "running") { await api.stop(); return; }
  if (!build.ok) { show("library"); return pick(); }
  if (!(settings.displayName || "").trim()) { show("settings"); $("#s-name").focus(); return toast("Pick a display name first.", true); }
  gameState = "launching"; renderPlay();
  const r = await api.launch();
  if (!r.ok) { gameState = "idle"; renderPlay(); return toast(r.reason, true); }
}

function snow() {
  let html = "";
  for (let i = 0; i < 40; i++) {
    const r = Math.random, size = 1.5 + r() * 3;
    html += `<i style="left:${r() * 100}%;top:${r() * 70}%;width:${size}px;height:${size}px;animation-duration:${12 + r() * 16}s;animation-delay:${-r() * 30}s;--dx:${(r() - .5) * 120}px;--o:${.25 + r() * .5}"></i>`;
  }
  $(".snow").innerHTML = html;
}

function bindSettings() {
  const map = { "#s-name": "displayName", "#s-backend": "backendUrl", "#s-site": "websiteUrl", "#s-auth-api": "authApiUrl", "#s-args": "extraArgs" };
  let t;
  for (const [sel, key] of Object.entries(map)) {
    const el = $(sel); el.value = settings[key] || "";
    el.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        settings = await api.setSettings({ [key]: el.value.trim() });
        renderPlay();
        if (key === "backendUrl") pingBackend();
        if (key === "authApiUrl") setAuthMode(authMode);
      }, 400);
    });
  }
  const c = $("#s-close"); c.checked = !!settings.closeOnLaunch;
  c.addEventListener("change", async () => { settings = await api.setSettings({ closeOnLaunch: c.checked }); });
}

async function init() {
  snow();
  $("#min").onclick = () => api.minimize();
  $("#close").onclick = () => api.close();
  document.querySelectorAll(".nav").forEach((n) => n.addEventListener("click", () => show(n.dataset.view)));
  $("#play").onclick = onPlay;
  $("#auth-tab-login").onclick = () => setAuthMode("login");
  $("#auth-tab-register").onclick = () => setAuthMode("register");
  $("#auth-form").addEventListener("submit", submitAuth);
  $("#auth-verify-submit").onclick = verifyEmailCode;
  $("#auth-forgot").onclick = requestPasswordReset;
  $("#auth-resend").onclick = resendVerification;
  $("#account-logout").onclick = logoutAccount;
  $("#pick").onclick = pick;
  $("#install-archive").onclick = installArchive;
  api.onBuildProgress((d) => { $("#install-progress").hidden = false; $("#install-progress-fill").style.width = Math.max(0, Math.min(100, d.percent || 0)) + "%"; $("#install-progress-label").textContent = d.status || "Working…"; });
  $("#open-folder").onclick = () => (build.buildPath ? api.openBuild() : toast("Pick a build folder first.", true));
  $("#open-site").onclick = () => (settings.websiteUrl ? api.openExternal(settings.websiteUrl) : (show("settings"), $("#s-site").focus(), toast("Paste your Vercel link in Settings.")));

  api.onGameStatus((d) => {
    if (d.state === "running") { gameState = "running"; toast("Game launched. Have fun."); }
    if (d.state === "closed") { gameState = "idle"; if (d.reason) toast(d.reason, true); }
    renderPlay();
  });

  settings = await api.getSettings();
  bindSettings();
  setAuthMode("login");
  renderAccount();
  if (settings.authApiUrl) {
    try {
      account = await api.getAccount();
      renderAccount();
    } catch (err) {
      $("#auth-status").textContent = err.message || "Account service is not available.";
    }
  }
  build = await api.checkBuild();
  renderBuild();
  pingBackend();
  setInterval(pingBackend, 15000);
}
init();


// Aurora Store view.
(async function bindAuroraStore() {
 const guest=document.querySelector("#launcher-store-guest");
 const member=document.querySelector("#launcher-store-member");
 const status=document.querySelector("#launcher-store-status");
 const form=document.querySelector("#launcher-store-form");
 if(!form)return;
 const refresh=async()=>{
  const signed=!!account;
  guest.hidden=signed; member.hidden=!signed;
  if(!signed)return;
  document.querySelector("#launcher-store-email").textContent=account.email||"Signed in to Aurora";
  try{
   const data=await api.getStoreCatalog();const select=document.querySelector("#launcher-store-price");select.innerHTML="";
   for(const p of data.products||[])for(const price of (data.prices||[]).filter(x=>x.product_id===p.id)){
    const opt=document.createElement("option");opt.value=price.id;
    opt.textContent=p.name+" · "+(price.duration_days>=36500?"Lifetime":price.duration_days+" days")+" · "+Number(price.amount).toFixed(2)+" "+price.currency;select.append(opt);
   }
   if(!select.options.length)status.textContent="No products are currently available.";
  }catch(e){status.textContent=e.message;}
 };
 document.querySelector("#launcher-store-login").addEventListener("click",()=>show("account"));
 document.querySelectorAll(".nav").forEach(n=>n.addEventListener("click",()=>{if(n.dataset.view==="store")refresh();}));
 form.addEventListener("submit",async e=>{
  e.preventDefault();const button=document.querySelector("#launcher-store-submit");button.disabled=true;button.textContent="Submitting…";
  try{
   const result=await api.submitStoreOrder({
    price_id:document.querySelector("#launcher-store-price").value,
    brand:document.querySelector("#launcher-store-brand").value,
    reference:document.querySelector("#launcher-store-reference").value.trim(),
    proof_url:document.querySelector("#launcher-store-proof").value.trim()
   });
   document.querySelector("#launcher-store-reference").value="";document.querySelector("#launcher-store-proof").value="";
   status.textContent=result.message+" Order ID: "+result.order.id;
  }catch(err){status.textContent=err.message;}
  finally{button.disabled=false;button.textContent="Submit order for review";}
 });
 const originalRenderAccount=renderAccount;
 renderAccount=function(){originalRenderAccount();refresh();};
})();
