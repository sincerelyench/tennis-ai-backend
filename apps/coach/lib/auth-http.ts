import { cookies } from "next/headers";
import { sessionAccount, logoutToken } from "./store";
import { basePath } from "./paths";

export const SESSION_COOKIE = "coach_session";

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function readSessionToken(request?: Request) {
  const auth = request?.headers.get("authorization") || "";
  const bearer = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : "";
  if (bearer) return bearer;
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value || "";
}

export async function requireCoach(request?: Request) {
  const token = await readSessionToken(request);
  const account = sessionAccount(token);
  if (!account) return { account: null, token: "" };
  return { account, token };
}

function cookieSecureEnabled() {
  // Do NOT key off NODE_ENV — next build inlines it as "production" and breaks
  // local http:// cookie jars. Prod .env should set COACH_COOKIE_SECURE=1.
  const flag = String(process.env.COACH_COOKIE_SECURE || "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

export function setSessionCookie(token: string) {
  const path = basePath() || "/";
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "Path=" + path,
    "SameSite=Lax",
    "Max-Age=" + String(30 * 24 * 3600),
  ];
  if (cookieSecureEnabled()) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie() {
  const path = basePath() || "/";
  return `${SESSION_COOKIE}=; HttpOnly; Path=${path}; SameSite=Lax; Max-Age=0`;
}

export async function destroySession(request?: Request) {
  const token = await readSessionToken(request);
  logoutToken(token);
}
