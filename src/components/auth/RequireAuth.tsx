import type { ReactNode } from "react";
import { useAuth } from "../../lib/authContext";

interface Props {
  children: ReactNode;
  /** When set, the profile must hold at least one of these roles. */
  roles?: string[];
  /**
   * An additional check the caller computes, for access that depends on *which* thing is being
   * opened rather than on a role: league admin, where the answer differs per conf.
   *
   * `null` means "still resolving" and holds the checking state. A gate that read undetermined as
   * `false` would flash Not authorized at someone who does have access, because the data the
   * answer depends on arrives a moment after the session does.
   */
  allow?: boolean | null;
  /** Optional page-specific sign-in prompt heading. */
  signInTitle?: string;
  /** Optional page-specific explanation of why Discord login is needed. */
  signInBody?: string;
}

/**
 * Gates content behind a session.
 *
 * Prompts in place rather than redirecting to the login route so deep links stay visible and
 * `login()` captures the exact URL the visitor wants to return to.
 */
export function RequireAuth({ children, roles, allow, signInTitle, signInBody }: Props) {
  const { isAuthenticated, loading, error, hasRole, login } = useAuth();

  if (loading || allow === null) {
    return <div className="py-16 text-center text-text-subtle">Checking your session...</div>;
  }

  if (!isAuthenticated) {
    return (
      <NoticePanel
        title={signInTitle ?? "Sign in required"}
        body={
          error
            ? `Couldn't reach the login service: ${error}`
            : (signInBody ?? "Log in with Discord to view this page.")
        }
      >
        <button
          onClick={login}
          className="bg-transparent border border-brand rounded-md px-4 py-2 cursor-pointer text-text-bright font-heading text-sm "
        >
          Log in with Discord
        </button>
      </NoticePanel>
    );
  }

  if (roles?.length && !hasRole(...roles)) {
    return <NoticePanel title="Not authorized" body="Your account doesn't have access to this page." />;
  }

  if (allow === false) {
    return <NoticePanel title="Not authorized" body="Your account doesn't have access to this page." />;
  }

  return <>{children}</>;
}

/**
 * The full-page notice this gate renders. Exported so a page that has passed the gate but has
 * nothing to show can say so in the same shape, rather than inventing a second empty state.
 */
export function NoticePanel({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="max-w-[500px] mx-auto mt-16 text-center px-5">
      <h2 className="font-display text-[24px] text-text-bright mb-2">{title}</h2>
      <p className="text-text-secondary mb-5">{body}</p>
      {children}
    </div>
  );
}
