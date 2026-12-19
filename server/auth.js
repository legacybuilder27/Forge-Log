import crypto from "node:crypto";

const COOKIE = "forge_session";
const MAX_AGE_SEC = 30 * 24 * 60 * 60;

export function pinEnabled() {
  return Boolean(process.env.APP_PIN);
}

function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  return crypto
    .createHash("sha256")
    .update(`forge-log:${process.env.APP_PIN || ""}`)
    .digest("hex");
}

function sign(value) {
  return crypto.createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        if (index === -1) return [part, ""];
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      }),
  );
}

function cookieSecure() {
  return process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
}

export function createSessionCookie() {
  const expires = Date.now() + MAX_AGE_SEC * 1000;
  const payload = `ok.${expires}`;
  const token = `${payload}.${sign(payload)}`;
  const parts = [
    `${COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${MAX_AGE_SEC}`,
  ];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie() {
  const parts = [
    `${COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function isUnlocked(req) {
  if (!pinEnabled()) return true;
  const token = parseCookies(req.headers.cookie || "")[COOKIE];
  if (!token) return false;
  const pieces = token.split(".");
  if (pieces.length !== 3) return false;
  const [flag, expires, signature] = pieces;
  const payload = `${flag}.${expires}`;
  const expected = sign(payload);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    return false;
  }
  return flag === "ok" && Number(expires) > Date.now();
}

export function pinsMatch(input) {
  const expected = String(process.env.APP_PIN || "");
  const given = String(input || "");
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function requireUnlock(req, res, next) {
  if (!pinEnabled()) return next();
  const path = req.path || "";
  if (
    path === "/api/health" ||
    path === "/api/auth/status" ||
    path === "/api/auth/unlock"
  ) {
    return next();
  }
  if (!path.startsWith("/api/")) return next();
  if (isUnlocked(req)) return next();
  res.status(401).json({ error: "PIN required" });
}
