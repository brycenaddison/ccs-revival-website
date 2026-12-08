/**
 * Who is signed in.
 *
 * The session token is an httpOnly cookie, so JavaScript cannot read it — there is no token
 * to decode and no local storage to sync. Identity is discovered by asking the server
 * (`GET /auth/me`) once on mount, and re-asking after anything that could have changed it.
 *
 * Login is a full-page navigation to the API, not a fetch, so this provider does not observe
 * the login itself: the browser leaves, Discord redirects back to the site root, and the
 * fresh mount's `/auth/me` is what discovers the new session.
 *
 * Linking a Riot account is different — it runs in a popup and reports back by `postMessage`, so
 * this provider does see it through, and re-reads `/auth/me` afterwards for the new puuid. Riot
 * Sign On is not a login: it only attaches an account to an already-signed-in profile.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryRoots } from "./queries";
import { clearReturnTo, saveReturnTo } from "./authReturnTo";
import {
  ANONYMOUS,
  auth,
  errorMessage,
  isAbort,
  type AccountVerificationMethods,
  type AdminLeague,
  type Identity,
  type RiotLinkMessage,
  type RiotLinkStatus,
  type SessionProfile,
} from "./api";

interface AuthContextValue {
  /** Always populated; `ANONYMOUS` until proven otherwise. Check `loading` before trusting it. */
  identity: Identity;
  profile: SessionProfile | null;
  roles: string[];
  /**
   * Confs granted to this profile explicitly. Not the whole answer to "what can they administer" —
   * a site admin gets every league without any of them appearing here. Use `useAdminAccess()`
   * (`lib/adminAccess.ts`) rather than reading this directly.
   */
  leagues: AdminLeague[];
  /**
   * The ownership proofs this deployment can serve. Read this before rendering a control that starts
   * one — a method whose configuration is missing answers 404 or 503, and the user finds out after
   * committing.
   */
  verification: AccountVerificationMethods;
  /**
   * Whether the RSO popup is worth offering: the deployment supports it **and** the local switch
   * below is on. The icon workflow has its own flag, `verification.profileIcon`, and the two are
   * independent — either can be the only one available.
   */
  canLinkRiot: boolean;
  isAuthenticated: boolean;
  /** True while the first `/auth/me` is in flight. Guards must wait rather than assume signed out. */
  loading: boolean;
  /** Set only for real faults — being signed out is not an error. */
  error: string | null;
  /** True if the profile holds any one of the given roles. */
  hasRole: (...roles: string[]) => boolean;
  /** Navigates away to Discord. Nothing after this call runs. */
  login: () => void;
  /**
   * Attaches a Riot account to this profile, via a popup. Resolves when the popup reports back or
   * is closed; the outcome is surfaced as a notice rather than returned.
   */
  linkRiot: () => Promise<void>;
  logout: () => Promise<void>;
  /** Ends sessions on every device, then drops local state. */
  logoutEverywhere: () => Promise<void>;
  /** Re-reads `/auth/me`; call after an action that may have changed roles or expired the session. */
  refresh: () => Promise<void>;
}

const AuthCtx = createContext<AuthContextValue | null>(null);

/**
 * Riot Sign On is off for now. Flip this back to `true` to restore it — the flow itself is intact and
 * unchanged; this only withdraws the two ways to start it (the account menu entry and the button in
 * Settings › Connections) and makes `linkRiot` a no-op so no other path can open the popup.
 *
 * It is deliberately **not** the switch for account linking as a whole. Settings › Connections now
 * adds accounts by name and proves them by profile icon, which is a different API surface with its
 * own server-side flag (`verification.profileIcon`) and is unaffected by this constant.
 *
 * Already-linked accounts still list in Settings › Connections: hiding what a profile is carrying
 * would be a different, larger change than pausing new links.
 */
// Annotated `boolean` rather than left as the literal `false`, so the code behind the flag stays
// live to the type checker instead of narrowing to unreachable.
export const RIOT_LINKING_ENABLED: boolean = false;

/**
 * What to say about a failed link. `denied` is the user cancelling at Riot's consent screen, so it
 * reads as a cancellation rather than a fault.
 */
const FAILURE_TEXT: Partial<Record<RiotLinkStatus, string>> = {
  denied: "Riot linking canceled.",
  invalid_state: "That link request expired or didn't match your session. Try again.",
  no_profile: "Your session is no longer valid — sign in again.",
  bad_gateway: "Riot didn't respond. Try again in a moment.",
  bad_request: "Couldn't link that Riot account.",
  error: "Couldn't link that Riot account.",
};

function successText(m: RiotLinkMessage): string {
  const who = m.riotId?.trim() || "your Riot account";
  if (m.status === "already_linked") return `${who} is already on your profile.`;
  // A merge absorbed another profile, which is worth saying out loud — it is not reversible.
  if (m.merged || m.status === "merged") return `Linked ${who}, merging in the profile that held it.`;
  return `Linked ${who}.`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [identity, setIdentity] = useState<Identity>(ANONYMOUS);
  const lastProfileId = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const profileId = identity.profile?.id ?? null;
    if (lastProfileId.current !== profileId) {
      queryClient.removeQueries({ predicate: query => query.queryKey[0] === "predictions" &&
        ["private", "manage", "settings"].includes(String(query.queryKey[1])) && query.queryKey[2] !== profileId });
      queryClient.removeQueries({ queryKey: queryRoots.media });
      queryClient.removeQueries({ queryKey: queryRoots.applications });
      queryClient.removeQueries({ queryKey: queryRoots.invitations });
      lastProfileId.current = profileId;
    }
  }, [identity.profile?.id, queryClient]);

  const read = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await auth.me({ signal });
      if (signal?.aborted) return;
      setIdentity(next);
      setError(null);
    } catch (e) {
      if (isAbort(e)) return;
      // A fault means we cannot prove a session, so present as signed out — but surface the
      // reason, since "the API is down" and "you are logged out" look identical otherwise.
      setIdentity(ANONYMOUS);
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    read(ac.signal).finally(() => { if (!ac.signal.aborted) setLoading(false); });
    return () => ac.abort();
  }, [read]);

  const refresh = useCallback(() => read(), [read]);

  const login = useCallback(() => {
    const here = `${window.location.pathname}${window.location.search}`;
    const target = saveReturnTo(here);
    window.location.assign(auth.loginUrl(target));
  }, []);

  const canLinkRiot = RIOT_LINKING_ENABLED && identity.accountVerification.rso;

  // The provider reports the Riot-link outcome because it owns the flow; both nav menus that start it
  // unmount on click, so neither could show it.
  const linkRiot = useCallback(async () => {
    if (!canLinkRiot) return;

    const popup = window.open(auth.riotLinkUrl(), "ccs-riot-link", "width=520,height=720");
    if (!popup) {
      toast.error("Allow pop-ups for this site to link a Riot account.");
      return;
    }

    // Resolves with the callback's report, or `null` if the window went away without one — a
    // deployment with RSO unconfigured 404s, and cross-origin that looks the same as being closed.
    const result = await new Promise<RiotLinkMessage | null>(resolve => {
      let poll: ReturnType<typeof setInterval> | undefined;
      const cleanup = () => {
        window.removeEventListener("message", onMessage);
        clearInterval(poll);
      };
      // Hoisted, so `cleanup` can reference it before this line.
      function onMessage(e: MessageEvent) {
        if (!auth.isRiotLinkMessage(e)) return;
        cleanup();
        resolve(e.data);
      }
      window.addEventListener("message", onMessage);
      poll = setInterval(() => {
        if (!popup.closed) return;
        cleanup();
        resolve(null);
      }, 500);
    });

    // Closed without reporting: the user walked away. Nothing happened, so say nothing.
    if (result === null) return;

    if (result.ok) {
      // The new puuid is already in `/auth/me`, so re-read it rather than trusting the payload.
      await read();
      // A verified-account transfer can merge prediction wallets into the surviving profile.
      await queryClient.invalidateQueries({ queryKey: queryRoots.predictions });
      toast.success(successText(result));
      return;
    }
    toast.error(FAILURE_TEXT[result.status] ?? "Couldn't link that Riot account.");
  }, [read, canLinkRiot, queryClient]);

  const clear = useCallback(async (end: () => Promise<void>) => {
    // Swallow the failure deliberately: the cookie may already be gone, and leaving the UI
    // in a signed-in state when the user asked to leave is the worse outcome.
    try { await end(); } catch { /* fall through to clearing local state */ }
    clearReturnTo();
    setIdentity(ANONYMOUS);
    setError(null);
  }, []);

  const logout = useCallback(() => clear(() => auth.logout()), [clear]);
  const logoutEverywhere = useCallback(() => clear(() => auth.logoutAll()), [clear]);

  const hasRole = useCallback(
    (...roles: string[]) => roles.some(r => identity.roles.includes(r)),
    [identity.roles],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      identity,
      profile: identity.profile,
      roles: identity.roles,
      leagues: identity.leagues,
      verification: identity.accountVerification,
      canLinkRiot,
      isAuthenticated: identity.authenticated,
      loading,
      error,
      hasRole,
      login,
      linkRiot,
      logout,
      logoutEverywhere,
      refresh,
    }),
    [identity, canLinkRiot, loading, error, hasRole, login, linkRiot, logout, logoutEverywhere, refresh],
  );

  return (
    <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside an AuthProvider");
  return ctx;
}
