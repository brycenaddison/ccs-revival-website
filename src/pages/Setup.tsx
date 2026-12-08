/**
 * First-time setup for a newly Discord-created profile: who you are, then which accounts are you.
 *
 * Setup completes after step one (`PUT /profiles/me` clears `setupRequired`). Step two is a
 * skippable prompt on the way out so new players can link and verify a Riot account right away.
 * Finishing returns the user to any saved deep link (for example `/team-invitations` from a
 * Discord DM) before falling back to their profile page.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, Link2 } from "lucide-react";
import { PageShell } from "../components/layout/PageShell";
import { ProfilePresentationForm } from "../components/profile/ProfilePresentationForm";
import { playerPath } from "../components/profile/PlayerLink";
import { RequireAuth } from "../components/auth/RequireAuth";
import { UnverifiedAccounts } from "../components/settings/profile/UnverifiedAccounts";
import { ErrorLine } from "../components/admin/adminUi";
import { RiotAccountCards } from "../components/profile/RiotAccountCards";
import { useAuth } from "../lib/authContext";
import { consumeReturnTo, peekReturnTo, returnDestinationLabel } from "../lib/authReturnTo";
import { queries } from "../lib/queries";
import { errorMessage } from "../lib/api";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function Setup() {
  const { profile, verification, canLinkRiot, linkRiot } = useAuth();
  const navigate = useNavigate();
  /** The id from the save, so the finish button works even if the session refresh is still in air. */
  const [savedId, setSavedId] = useState<number | null>(null);
  const [returnTo] = useState<string | null>(() => peekReturnTo());

  return (
    <PageShell maxWidth={760}>
      <RequireAuth>
        <div className="mx-auto rounded-lg border border-border bg-bg2 p-5 sm:p-7">
          {savedId === null ? (
            <>
              <p className="mb-1 font-heading text-xs text-brand">
                Step 1 of 2
              </p>
              <h1 className="font-display text-[28px] text-text-bright">
                Set up your player profile
              </h1>
              <p className="mb-7 mt-2 max-w-[620px] text-sm text-text-secondary">
                Tell players, production, and content how to refer to you. These details are public
                and can be changed later in Settings.
              </p>
              {profile && (
                <ProfilePresentationForm
                  initial={{
                    nickname: profile.nickname ?? profile.name ?? "",
                    pronouns: profile.pronouns ?? "",
                    pronunciation: profile.pronunciation ?? "",
                  }}
                  submitLabel="Save and continue"
                  onSaved={saved => setSavedId(saved.id)}
                />
              )}
            </>
          ) : (
            <AccountsStep
              profileId={savedId}
              canVerify={verification.profileIcon}
              canLinkRiot={canLinkRiot}
              linkRiot={linkRiot}
              returnTo={returnTo}
              onDone={() => {
                const next = consumeReturnTo() ?? returnTo;
                navigate(next ?? playerPath(savedId), { replace: true });
              }}
            />
          )}
        </div>
      </RequireAuth>
    </PageShell>
  );
}

function AccountsStep({
  profileId,
  canVerify,
  canLinkRiot,
  linkRiot,
  returnTo,
  onDone,
}: {
  profileId: number;
  canVerify: boolean;
  canLinkRiot: boolean;
  linkRiot: () => Promise<void>;
  returnTo: string | null;
  onDone: () => void;
}) {
  const { data, isPending, error } = useQuery(queries.profileAccounts(profileId));

  const verifiedCount = data?.accounts.length ?? 0;
  const unverifiedCount = data?.unverifiedAccounts.length ?? 0;
  const hasVerified = verifiedCount > 0;
  const hasUnverifiedOnly = !hasVerified && unverifiedCount > 0;
  const destinationLabel = returnDestinationLabel(returnTo);

  const exitLabel = hasVerified
    ? (destinationLabel ?? "Go to my profile")
    : hasUnverifiedOnly
      ? "Continue without verifying"
      : "Skip for now";

  return (
    <>
      <p className="mb-1 font-heading text-xs text-brand">Step 2 of 2</p>
      <h1 className="font-display text-[28px] text-text-bright">
        Add your Riot accounts
      </h1>
      <p className="mt-2 max-w-[620px] text-sm text-text-secondary">
        Linking your Riot accounts helps scouting and roster staff. You&apos;ll need to verify at
        least one account to be eligible for team rosters.
      </p>
      <p className="mt-1.5 max-w-[620px] text-xs text-text-dim">
        Already have an OP.GG multisearch link for your accounts? Paste it in to add them all at once.
      </p>

      {isPending ? (
        <p className="mt-6 text-text-dim">Loading your accounts…</p>
      ) : error ? (
        // The step is optional, so a failed read must not trap anybody here.
        <ErrorLine message={`Couldn't load your accounts: ${errorMessage(error)}`} />
      ) : data ? (
        <>
          {data.accounts.length > 0 && (
            <div className="mt-5">
              <RiotAccountCards accounts={data.accounts} />
            </div>
          )}
          <UnverifiedAccounts accounts={data.unverifiedAccounts} canVerify={canVerify} />
        </>
      ) : (
        <p className="mt-6 text-text-dim">
          Your accounts aren&apos;t available right now. You can add them in Settings later.
        </p>
      )}

      {canLinkRiot && (
        <div className="mt-5 border-t border-border pt-4">
          <Button type="button" variant="outline" size="sm" onClick={() => void linkRiot()}>
            <Link2 size={14} aria-hidden="true" />
            Sign in with Riot
          </Button>
          <p className="mt-1.5 text-xs text-text-dim">
            Opens Riot sign-in in a pop-up and verifies the account in one step.
          </p>
        </div>
      )}

      {hasUnverifiedOnly && (
        <Alert className="mt-5 border-ccs-orange/40 bg-ccs-orange/10">
          <AlertCircle size={15} className="text-ccs-orange" aria-hidden="true" />
          <AlertDescription className="text-text-secondary">
            You added a Riot account, but it isn&apos;t verified yet. Complete the icon check above
            before continuing if you&apos;re joining a team roster.
          </AlertDescription>
        </Alert>
      )}

      <div className="mt-7 border-t border-border pt-5">
        <Button
          type="button"
          variant={hasVerified ? "default" : "outline"}
          onClick={onDone}
        >
          {exitLabel}
          <ArrowRight size={15} aria-hidden="true" />
        </Button>
        <p className="mt-2 text-xs text-text-dim">
          Accounts can be added and verified any time in Settings &rarr; Connections.
        </p>
      </div>
    </>
  );
}
