/**
 * One setup gate for the route tree.
 *
 * Keeping this above Routes makes `setupRequired` a session invariant instead of a convention each
 * signed-in page has to remember. Anonymous readers are untouched; incomplete signed-in profiles may
 * reach only `/setup`, whose normal page chrome still exposes logout.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/authContext";
import { clearReturnTo, consumeReturnTo, peekReturnTo, saveReturnTo } from "../../lib/authReturnTo";
import { playerPath } from "../profile/PlayerLink";

export function SetupGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading, profile } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  /*
   * Whether this visit to `/setup` began with setup actually outstanding.
   *
   * The completion write and the redirect out are the same event: saving the presentation form sets
   * `setupRequired: false` and refreshes the session, so the moment it lands this gate would bounce
   * the page it landed on. Remembering that setup was pending on arrival hands the rest of the flow
   * back to the page, which navigates itself when the player is done.
   *
   * A ref rather than state: nothing renders differently for it, and it must not be a dependency of
   * anything. It resets on reload, which is the behavior we want: coming back to `/setup` later,
   * with nothing left to set up, still goes to the profile.
   */
  const inFlow = useRef(false);
  if (profile?.setupRequired && pathname === "/setup") inFlow.current = true;

  // Run before child `<Navigate>` effects so intercepted deep links are persisted prior to redirect.
  useLayoutEffect(() => {
    if (loading || !isAuthenticated || !profile?.setupRequired) return;
    if (pathname !== "/setup" && pathname !== "/") {
      saveReturnTo(`${pathname}${search}`);
    }
  }, [isAuthenticated, loading, pathname, profile?.setupRequired, search]);

  // Restore any saved post-login destination once a completed profile lands back on `/` after OAuth.
  useEffect(() => {
    if (loading || !isAuthenticated || !profile || profile.setupRequired) return;
    if (pathname === "/setup") return;

    const current = `${pathname}${search}`;
    const pending = peekReturnTo();
    if (!pending) return;
    if (pending === current) {
      clearReturnTo();
      return;
    }
    if (pathname === "/") {
      const target = consumeReturnTo();
      if (target) navigate(target, { replace: true });
    }
  }, [isAuthenticated, loading, navigate, pathname, profile, search]);

  if (loading) {
    return <div className="min-h-screen bg-bg grid place-items-center text-text-subtle">Checking your session…</div>;
  }

  if (isAuthenticated && profile?.setupRequired && pathname !== "/setup") {
    return <Navigate to="/setup" replace />;
  }

  if (
    isAuthenticated &&
    profile &&
    !profile.setupRequired &&
    pathname === "/setup" &&
    !inFlow.current
  ) {
    return <Navigate to={playerPath(profile.id)} replace />;
  }

  return <>{children}</>;
}
