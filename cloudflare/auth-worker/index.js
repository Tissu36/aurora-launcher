const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors }
});
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization"
};
const fail = (message, status = 400) => json({ error: message }, status);
const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const bytesToHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
const sha256 = async (value) => bytesToHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
async function passwordHash(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), (x) => parseInt(x, 16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return bytesToHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256));
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function rateLimit(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await sha256(ip + ":" + env.RATE_LIMIT_SECRET);
  const windowStart = Math.floor(Date.now() / 900000);
  await env.DB.prepare(`INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
    window_start = excluded.window_start`).bind(key, windowStart).run();
  const row = await env.DB.prepare("SELECT count FROM rate_limits WHERE key = ?1").bind(key).first();
  return (row?.count || 0) > 10;
}
async function sendEmail(env, to, subject, html) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !env.APP_BASE_URL) throw new Error("Email delivery is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, html })
  });
  if (!response.ok) throw new Error("Email provider rejected the message.");
}
async function issueEmailToken(env, user, purpose) {
  const token = randomToken(), tokenHash = await sha256(token), created = now();
  const lifetime = purpose === "verify_email" ? 86400 : 3600;
  await env.DB.prepare("DELETE FROM email_tokens WHERE user_id = ?1 AND purpose = ?2").bind(user.id, purpose).run();
  await env.DB.prepare("INSERT INTO email_tokens (token_hash,user_id,purpose,expires_at,created_at) VALUES (?1,?2,?3,?4,?5)")
    .bind(tokenHash, user.id, purpose, created + lifetime, created).run();
  const base = env.APP_BASE_URL.replace(/\/$/, "");
  if (purpose === "verify_email") {
    const link = base + "/verify?token=" + encodeURIComponent(token);
    await sendEmail(env, user.email, "Verify your Aurora account", `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h1>Verify your Aurora ID</h1><p>Confirm your email address to activate your account.</p><p><a style="display:inline-block;padding:13px 20px;background:#8bdcff;color:#07111e;text-decoration:none;border-radius:8px;font-weight:bold" href="${link}">Verify email</a></p><p>This link expires in 24 hours. If you did not create an Aurora account, ignore this email.</p></div>`);
  } else {
    const link = base + "/reset?token=" + encodeURIComponent(token);
    await sendEmail(env, user.email, "Reset your Aurora password", `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h1>Reset your Aurora password</h1><p>Use this one-time link to choose a new password.</p><p><a style="display:inline-block;padding:13px 20px;background:#8bdcff;color:#07111e;text-decoration:none;border-radius:8px;font-weight:bold" href="${link}">Reset password</a></p><p>This link expires in one hour. If you did not request this, ignore this email.</p></div>`);
  }
}
async function consumeToken(env, token, purpose) {
  if (!token || token.length > 200) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare("SELECT user_id FROM email_tokens WHERE token_hash=?1 AND purpose=?2 AND expires_at>?3")
    .bind(hash, purpose, now()).first();
  if (!row) return null;
  await env.DB.prepare("DELETE FROM email_tokens WHERE token_hash=?1").bind(hash).run();
  return row.user_id;
}
async function currentUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const tokenHash = await sha256(auth.slice(7));
  return env.DB.prepare(`SELECT users.id,users.email,users.display_name AS displayName
    FROM sessions JOIN users ON users.id=sessions.user_id
    WHERE sessions.token_hash=?1 AND sessions.expires_at>?2`).bind(tokenHash, now()).first();
}
function page(title, body) {
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Aurora</title><style>body{margin:0;background:#080d1d;color:#edf5ff;font:16px Arial;display:grid;place-items:center;min-height:100vh}.card{width:min(440px,calc(100% - 48px));background:#111a30;padding:32px;border:1px solid #283b5b;border-radius:18px}h1{margin-top:0}p{color:#aebbd0;line-height:1.5}input,button{box-sizing:border-box;width:100%;padding:13px;margin-top:12px;border-radius:8px;border:1px solid #405477}input{background:#080f20;color:white}button{background:#8bdcff;color:#07111e;font-weight:bold;cursor:pointer}</style></head><body><main class="card"><h1>${title}</h1>${body}</main></body></html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, service: "aurora-auth" });
    if (url.pathname === "/verify" && request.method === "GET") {
      if (!env.DB) return page("Aurora setup needed", "<p>The account database is not configured.</p>");
      const userId = await consumeToken(env, url.searchParams.get("token"), "verify_email");
      if (!userId) return page("Link expired", "<p>This verification link is invalid or expired. Request another verification email from the launcher.</p>");
      await env.DB.prepare("UPDATE users SET email_verified_at=?1 WHERE id=?2").bind(now(), userId).run();
      return page("Email verified", "<p>Your Aurora email is verified. Return to the launcher and log in.</p>");
    }
    if (url.pathname === "/reset" && request.method === "GET") {
      const token = url.searchParams.get("token") || "";
      if (!token || token.length > 200) return page("Invalid reset link", "<p>Request a new password reset from the Aurora launcher.</p>");
      return page("Choose a new password", `<p>Enter a new password for your Aurora account.</p><form id="f"><input id="p" type="password" minlength="10" maxlength="128" required placeholder="New password (10–128 characters)"><button>Update password</button></form><p id="s" role="status"></p><script>document.getElementById('f').addEventListener('submit',async e=>{e.preventDefault();const s=document.getElementById('s');s.textContent='Updating…';try{const r=await fetch('/v1/reset-password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:${JSON.stringify(token)},password:document.getElementById('p').value})});const d=await r.json();if(!r.ok)throw Error(d.error||'Could not reset password');s.textContent='Password updated. Return to Aurora and log in.';document.getElementById('f').remove()}catch(x){s.textContent=x.message}}</script>`);
    }
    if (!url.pathname.startsWith("/v1/")) return fail("Not found.", 404);
    if (!env.DB || !env.RATE_LIMIT_SECRET) return fail("Auth service is not configured.", 503);
    if (Number(request.headers.get("content-length") || 0) > 12000) return fail("Request is too large.", 413);
    try {
      if (await rateLimit(request, env)) return fail("Too many attempts. Try again in 15 minutes.", 429);
      if (url.pathname === "/v1/register" && request.method === "POST") {
        const body = await request.json(), email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || ""), displayName = String(body.displayName || "").trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail("Enter a valid email address.");
        if (password.length < 10 || password.length > 128) return fail("Password must be 10–128 characters.");
        if (displayName.length < 2 || displayName.length > 24) return fail("Display name must be 2–24 characters.");
        const id = crypto.randomUUID(), salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await passwordHash(password, salt);
        try {
          await env.DB.prepare("INSERT INTO users (id,email,display_name,password_salt,password_hash,created_at,email_verified_at) VALUES (?1,?2,?3,?4,?5,?6,NULL)")
            .bind(id,email,displayName,salt,hash,now()).run();
        } catch { return fail("An account with that email may already exist.",409); }
        try { await issueEmailToken(env,{id,email},"verify_email"); }
        catch { await env.DB.prepare("DELETE FROM users WHERE id=?1").bind(id).run(); return fail("We couldn't send the verification email. Please try again later.",503); }
        return json({ verificationRequired:true, email },201);
      }
      if (url.pathname === "/v1/resend-verification" && request.method === "POST") {
        const body = await request.json(), email = String(body.email || "").trim().toLowerCase();
        const user = await env.DB.prepare("SELECT id,email,email_verified_at FROM users WHERE email=?1").bind(email).first();
        if (user && !user.email_verified_at) await issueEmailToken(env,user,"verify_email");
        return json({ ok:true, message:"If the account needs verification, an email has been sent." });
      }
      if (url.pathname === "/v1/forgot-password" && request.method === "POST") {
        const body = await request.json(), email = String(body.email || "").trim().toLowerCase();
        const user = await env.DB.prepare("SELECT id,email FROM users WHERE email=?1 AND email_verified_at IS NOT NULL").bind(email).first();
        if (user) await issueEmailToken(env,user,"reset_password");
        return json({ ok:true, message:"If a verified account exists for that email, a reset link has been sent." });
      }
      if (url.pathname === "/v1/reset-password" && request.method === "POST") {
        const body = await request.json(), password = String(body.password || "");
        if (password.length < 10 || password.length > 128) return fail("Password must be 10–128 characters.");
        const userId = await consumeToken(env, String(body.token || ""), "reset_password");
        if (!userId) return fail("This password-reset link is invalid or expired.", 400);
        const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16))), hash = await passwordHash(password,salt);
        await env.DB.prepare("UPDATE users SET password_salt=?1,password_hash=?2 WHERE id=?3").bind(salt,hash,userId).run();
        await env.DB.prepare("DELETE FROM sessions WHERE user_id=?1").bind(userId).run();
        return json({ ok:true });
      }
      if (url.pathname === "/v1/login" && request.method === "POST") {
        const body = await request.json(), email = String(body.email || "").trim().toLowerCase(), password = String(body.password || "");
        if (!email || password.length > 128) return fail("Email or password is incorrect.",401);
        const user = await env.DB.prepare("SELECT id,email,display_name,password_salt,password_hash,email_verified_at FROM users WHERE email=?1").bind(email).first();
        if (!user) return fail("Email or password is incorrect.",401);
        const candidate = await passwordHash(password,user.password_salt);
        if (!sameText(candidate,user.password_hash)) return fail("Email or password is incorrect.",401);
        if (!user.email_verified_at) return fail("Verify your email before logging in. Use Resend verification on the Account screen.",403);
        const token = randomToken(), tokenHash = await sha256(token);
        await env.DB.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?1,?2,?3,?4)")
          .bind(tokenHash,user.id,now()+2592000,now()).run();
        return json({ token,user:{id:user.id,email:user.email,displayName:user.display_name} });
      }
      if (url.pathname === "/v1/me" && request.method === "GET") {
        const user = await currentUser(request,env);
        return user ? json({user}) : fail("Your session has expired. Please log in again.",401);
      }
      if (url.pathname === "/v1/logout" && request.method === "POST") {
        const auth = request.headers.get("Authorization") || "";
        if (auth.startsWith("Bearer ")) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?1").bind(await sha256(auth.slice(7))).run();
        return json({ok:true});
      }
      return fail("Not found.",404);
    } catch {
      return fail("The account service encountered an error.",500);
    }
  }
};
