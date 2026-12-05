const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

function accountUser(user: any) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.user_metadata?.display_name || user.user_metadata?.displayName || "Aurora Player",
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

async function authFetch(path: string, method = "GET", body?: unknown, accessToken?: string) {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    "Content-Type": "application/json",
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.msg || data.message || data.error_description || data.error || "Authentication request failed.";
    throw new Error(message);
  }
  return data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "");

  if (req.method === "GET" && path.endsWith("/health")) {
    return reply({ ok: true, service: "aurora-auth" });
  }

  try {
    if (req.method === "POST" && path.endsWith("/v1/register")) {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const displayName = String(body.displayName || "").trim();
      if (!email || password.length < 10 || password.length > 128 || displayName.length < 2 || displayName.length > 24) {
        return reply({ error: "Enter a valid email, a 10–128 character password, and a 2–24 character display name." }, 400);
      }
      const data = await authFetch("/signup", "POST", {
        email,
        password,
        data: { display_name: displayName },
      });
      if (!data.session?.access_token) {
        return reply({ verificationRequired: true, email: data.user?.email || email });
      }
      return reply({ token: data.session.access_token, refreshToken: data.session.refresh_token, user: accountUser(data.user) });
    }

    if (req.method === "POST" && path.endsWith("/v1/verify-email")) {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      const token = String(body.token || "").trim().replace(/\\s+/g, "");
      if (!email || !/^\\d{6}$/.test(token)) {
        return reply({ error: "Enter the email address and the 6-digit code from your Aurora email." }, 400);
      }
      const data = await authFetch("/verify", "POST", { type: "signup", email, token });
      if (!data.session?.access_token) return reply({ error: "Email verified. Please log in to continue." });
      return reply({ token: data.session.access_token, refreshToken: data.session.refresh_token, user: accountUser(data.user) });
    }

    if (req.method === "POST" && path.endsWith("/v1/login")) {
      const body = await req.json();
      const data = await authFetch("/token?grant_type=password", "POST", {
        email: String(body.email || "").trim().toLowerCase(),
        password: String(body.password || ""),
      });
      return reply({ token: data.access_token, refreshToken: data.refresh_token, user: accountUser(data.user) });
    }

    if (req.method === "POST" && path.endsWith("/v1/refresh")) {
      const body = await req.json();
      const refreshToken = String(body.refreshToken || "");
      if (!refreshToken) return reply({ error: "Session refresh token is missing." }, 400);
      const data = await authFetch("/token?grant_type=refresh_token", "POST", { refresh_token: refreshToken });
      return reply({ token: data.access_token, refreshToken: data.refresh_token, user: accountUser(data.user) });
    }

    if (req.method === "GET" && path.endsWith("/v1/me")) {
      const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Not signed in." }, 401);
      const user = await authFetch("/user", "GET", undefined, token);
      return reply({ user: accountUser(user) });
    }

    if (req.method === "POST" && path.endsWith("/v1/logout")) {
      const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (token) await authFetch("/logout", "POST", {}, token);
      return reply({ ok: true });
    }

    if (req.method === "POST" && path.endsWith("/v1/forgot-password")) {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      if (!email) return reply({ error: "Enter your account email." }, 400);
      await authFetch("/recover", "POST", { email });
      return reply({ ok: true });
    }

    if (req.method === "POST" && path.endsWith("/v1/resend-verification")) {
      const body = await req.json();
      const email = String(body.email || "").trim().toLowerCase();
      if (!email) return reply({ error: "Enter your account email." }, 400);
      await authFetch("/resend", "POST", { type: "signup", email });
      return reply({ ok: true });
    }

    return reply({ error: "Route not found." }, 404);
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Authentication service error." }, 400);
  }
});
