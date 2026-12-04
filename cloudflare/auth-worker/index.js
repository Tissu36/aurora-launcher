const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

const fail = (message, status = 400) => json({ error: message }, status);
const encoder = new TextEncoder();
const bytesToHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
const sha256 = async (value) => bytesToHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));

async function passwordHash(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), (x) => parseInt(x, 16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  return bytesToHex(bits);
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function rateLimit(request, env) {
  if (!env.RATE_LIMIT_SECRET) return false;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await sha256(ip + ":" + env.RATE_LIMIT_SECRET);
  const windowStart = Math.floor(Date.now() / 900000);
  await env.DB.prepare(`
    INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
      window_start = excluded.window_start
  `).bind(key, windowStart).run();
  const row = await env.DB.prepare("SELECT count FROM rate_limits WHERE key = ?1").bind(key).first();
  return (row?.count || 0) > 10;
}

async function createSession(env, userId) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(tokenHash, userId, expiresAt, Math.floor(Date.now() / 1000)).run();
  return token;
}

async function currentUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const tokenHash = await sha256(auth.slice(7));
  const now = Math.floor(Date.now() / 1000);
  return env.DB.prepare(`
    SELECT users.id, users.email, users.display_name AS displayName
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?1 AND sessions.expires_at > ?2
  `).bind(tokenHash, now).first();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type,authorization"
    }});
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, service: "aurora-auth" });
    if (!url.pathname.startsWith("/v1/")) return fail("Not found.", 404);
    if (!env.DB || !env.RATE_LIMIT_SECRET) return fail("Auth service is not configured.", 503);
    if (await rateLimit(request, env)) return fail("Too many attempts. Try again in 15 minutes.", 429);

    try {
      if (url.pathname === "/v1/register" && request.method === "POST") {
        const body = await request.json();
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        const displayName = String(body.displayName || "").trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail("Enter a valid email address.");
        if (password.length < 10 || password.length > 128) return fail("Password must be 10–128 characters.");
        if (displayName.length < 2 || displayName.length > 24) return fail("Display name must be 2–24 characters.");
        const id = crypto.randomUUID();
        const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await passwordHash(password, salt);
        try {
          await env.DB.prepare("INSERT INTO users (id,email,display_name,password_salt,password_hash,created_at) VALUES (?1,?2,?3,?4,?5,?6)")
            .bind(id, email, displayName, salt, hash, Math.floor(Date.now() / 1000)).run();
        } catch {
          return fail("An account with that email may already exist.", 409);
        }
        const token = await createSession(env, id);
        return json({ token, user: { id, email, displayName } }, 201);
      }

      if (url.pathname === "/v1/login" && request.method === "POST") {
        const body = await request.json();
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        if (!email || password.length > 128) return fail("Email or password is incorrect.", 401);
        const user = await env.DB.prepare("SELECT id,email,display_name,password_salt,password_hash FROM users WHERE email = ?1")
          .bind(email).first();
        if (!user) return fail("Email or password is incorrect.", 401);
        const candidate = await passwordHash(password, user.password_salt);
        if (!sameText(candidate, user.password_hash)) return fail("Email or password is incorrect.", 401);
        const token = await createSession(env, user.id);
        return json({ token, user: { id: user.id, email: user.email, displayName: user.display_name } });
      }

      if (url.pathname === "/v1/me" && request.method === "GET") {
        const user = await currentUser(request, env);
        return user ? json({ user }) : fail("Your session has expired. Please log in again.", 401);
      }

      if (url.pathname === "/v1/logout" && request.method === "POST") {
        const auth = request.headers.get("Authorization") || "";
        if (auth.startsWith("Bearer ")) {
          const tokenHash = await sha256(auth.slice(7));
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(tokenHash).run();
        }
        return json({ ok: true });
      }

      return fail("Not found.", 404);
    } catch {
      return fail("The account service encountered an error.", 500);
    }
  }
};
