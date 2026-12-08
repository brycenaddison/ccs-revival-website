/**
 * Session-scoped post-login return path.
 *
 * Discord OAuth callbacks and the first-time `/setup` gate both interrupt deep links such as
 * `/team-invitations`, `/my-applications`, and `/register?conf=...`. Persisting the validated
 * relative path in `sessionStorage` ensures returning and newly created players both land back on
 * the page they opened, even on API deployments that redirect the OAuth callback to `/`.
 */

import { safeReturnTo } from "./api";

const STORAGE_KEY = "ccs:auth:returnTo";
const TTL_MS = 15 * 60 * 1000;

interface StoredReturn {
  path: string;
  savedAt: number;
}

function readStored(): StoredReturn | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { path?: unknown; savedAt?: unknown };
    if (typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > TTL_MS) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const path = safeReturnTo(typeof parsed.path === "string" ? parsed.path : null);
    if (!path || path === "/") {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { path, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function saveReturnTo(path: string | null | undefined): string | null {
  const safe = safeReturnTo(path);
  if (!safe || safe === "/") return null;
  try {
    const payload: StoredReturn = { path: safe, savedAt: Date.now() };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage disabled or unavailable; OAuth query param still carries the path when supported.
  }
  return safe;
}

export function peekReturnTo(): string | null {
  return readStored()?.path ?? null;
}

export function clearReturnTo(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function consumeReturnTo(): string | null {
  const path = peekReturnTo();
  clearReturnTo();
  return path;
}

/** Human-readable destination label for the final step of `/setup`. */
export function returnDestinationLabel(path: string | null): string | null {
  if (!path) return null;
  if (path === "/team-invitations" || path.startsWith("/team-invitations?")) {
    return "Continue to team invitations";
  }
  if (path === "/register" || path.startsWith("/register?")) {
    return "Continue to team registration";
  }
  if (path === "/my-applications" || path.startsWith("/my-applications?")) {
    return "Continue to my applications";
  }
  return "Continue";
}
