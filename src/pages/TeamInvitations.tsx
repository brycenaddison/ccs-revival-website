/**
 * Team invitations (`/team-invitations`).
 *
 * The path is fixed by the bot's invitation DM (`FRONTEND_URL + "/team-invitations"`).
 * This page is authoritative even when Discord DMs fail. When an invitee accepting a playing role
 * has no verified Riot account yet, we prompt them right here (with both an inline verification
 * drawer and a link to Settings -> Connections) so captains aren't blocked at submission.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, BookOpen, Check, ChevronDown, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { PageShell } from "../components/layout/PageShell";
import { RequireAuth } from "../components/auth/RequireAuth";
import { ErrorLine } from "../components/admin/adminUi";
import { LABEL_CLASS } from "../components/stats/FilterBar";
import { PlayerLink } from "../components/profile/PlayerLink";
import { TeamStyleHeader } from "../components/TeamBadge";
import { UnverifiedAccounts } from "../components/settings/profile/UnverifiedAccounts";
import {
  ApplicationStatusPill,
  InvitationStatusPill,
  isPlaying,
  roleSummary,
} from "../components/apply/applyUi";
import { queries, queryRoots } from "../lib/queries";
import { teamGradientForInts } from "../lib/teamStyle";
import { fmtKickoff } from "../lib/utils";
import { errorMessage, respondToInvitation, type TeamInvitation } from "../lib/api";
import { useAuth } from "../lib/authContext";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function TeamInvitations() {
  return (
    <PageShell maxWidth={760}>
      <h1 className="mb-1 font-display text-[30px] text-text-bright">Team invitations</h1>
      <p className="mb-6 text-sm text-text-secondary">
        Teams that have asked you to join their roster.
      </p>
      <RequireAuth
        signInTitle="Sign in to view your invitations"
        signInBody="Log in with Discord to review and respond to team invitations sent to your account."
      >
        <Inbox />
      </RequireAuth>
    </PageShell>
  );
}

function Inbox() {
  const { profile, verification } = useAuth();
  const profileId = profile?.id ?? null;
  const needsRiotVerification = (profile?.puuids.length ?? 0) === 0;
  const [verifyOpen, setVerifyOpen] = useState(false);

  const { data, isPending, error } = useQuery({
    ...queries.myInvitations(profileId),
    enabled: profileId !== null,
  });
  const invitations = data ?? [];

  const accountsQuery = useQuery({
    ...queries.profileAccounts(profileId),
    enabled: profileId !== null && needsRiotVerification && verifyOpen,
  });

  if (profileId === null) return <ErrorLine message="Couldn't load your profile." />;
  if (isPending) return <p className="text-text-dim">Loading your invitations…</p>;
  if (error) {
    return <ErrorLine message={`Couldn't load your invitations: ${errorMessage(error)}`} />;
  }

  const waiting = invitations.filter(i => i.status === "pending");
  const answered = invitations.filter(i => i.status !== "pending");
  const hasActivePlayingInvite = invitations.some(
    i => (i.status === "pending" || i.status === "accepted") && isPlaying(i.roles ?? []),
  );

  if (invitations.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg2 p-6">
        <h2 className="font-display text-[20px] text-text-bright">Nothing waiting</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          No team has invited you yet. A captain has to find you in the CCS Discord to send one, so
          make sure you&apos;re in the server. You can also{" "}
          <Link to="/register" className="text-brand no-underline hover:underline">
            start a team of your own
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {needsRiotVerification && hasActivePlayingInvite && (
        <div className="flex flex-col gap-3">
          <Alert className="border-ccs-orange/40 bg-ccs-orange/10">
            <AlertCircle size={15} className="text-ccs-orange" aria-hidden="true" />
            <AlertTitle className="text-text-bright">Verify a Riot account to play</AlertTitle>
            <AlertDescription className="text-text-secondary">
              <p>
                Every starter and substitute needs at least one verified Riot account before their
                captain can submit the team application.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {verification.profileIcon && (
                  <Button
                    size="sm"
                    type="button"
                    onClick={() => setVerifyOpen(open => !open)}
                    aria-expanded={verifyOpen}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    {verifyOpen ? "Hide verification" : "Verify a Riot account here"}
                    <ChevronDown
                      size={14}
                      aria-hidden="true"
                      className={`transition-transform duration-150 ${verifyOpen ? "rotate-180" : ""}`}
                    />
                  </Button>
                )}
                <Button variant="outline" size="sm" asChild>
                  <Link to="/settings/connections" className="no-underline">
                    Open Settings &rarr; Connections
                  </Link>
                </Button>
              </div>
            </AlertDescription>
          </Alert>

          {verifyOpen && (
            <div className="rounded-lg border border-border bg-bg2 p-4">
              {accountsQuery.isPending ? (
                <p className="text-sm text-text-dim">Loading your Riot accounts…</p>
              ) : accountsQuery.error ? (
                <ErrorLine message={errorMessage(accountsQuery.error)} />
              ) : accountsQuery.data ? (
                <UnverifiedAccounts
                  accounts={accountsQuery.data.unverifiedAccounts}
                  canVerify={verification.profileIcon}
                />
              ) : null}
            </div>
          )}
        </div>
      )}

      {waiting.length > 0 && (
        <section>
          <span className={LABEL_CLASS}>Waiting on you</span>
          <div className="flex flex-col gap-3">
            {waiting.map(invitation => (
              <InvitationCard
                key={invitation.id}
                invitation={invitation}
                needsRiotVerification={needsRiotVerification}
                onSaved={toast.success}
              />
            ))}
          </div>
        </section>
      )}

      {answered.length > 0 && (
        <section>
          <span className={LABEL_CLASS}>Already answered</span>
          <div className="flex flex-col gap-3">
            {answered.map(invitation => (
              <InvitationCard
                key={invitation.id}
                invitation={invitation}
                needsRiotVerification={needsRiotVerification}
                onSaved={toast.success}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function InvitationCard({
  invitation,
  needsRiotVerification,
  onSaved,
}: {
  invitation: TeamInvitation;
  needsRiotVerification: boolean;
  onSaved: (message: string) => void;
}) {
  const qc = useQueryClient();
  const application = invitation.application;
  const team = application?.teamName ?? null;
  const pending = invitation.status === "pending";
  const roles = invitation.roles ?? [];
  const playingRole = isPlaying(roles);

  const locked =
    application !== undefined &&
    application.status !== "draft" &&
    application.status !== "rejected";

  const respond = useMutation({
    mutationFn: (response: "accepted" | "declined") =>
      respondToInvitation(invitation.id, response),
    onSuccess: async (_row, response) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.invitations }),
        qc.invalidateQueries({ queryKey: queryRoots.applications }),
      ]);
      if (response === "accepted" && playingRole && needsRiotVerification) {
        onSaved(
          `You're on ${team ?? "the team"}. Remember to verify a Riot account before your captain submits.`,
        );
      } else {
        onSaved(
          response === "accepted"
            ? `You're on ${team ?? "the team"}.`
            : `Declined ${team ?? "the invitation"}.`,
        );
      }
    },
  });

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-bg2">
      <TeamStyleHeader
        name={team ?? `Invitation ${invitation.id}`}
        code={application?.teamCode ?? ""}
        logo={application?.logo ?? null}
        background={teamGradientForInts(
          application?.color ?? null,
          application?.colorSecondary ?? null,
        )}
      />

      <div className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-text-secondary">
              {invitation.confName && <>{invitation.confName} · </>}
              {roles.length > 0 ? (
                <>
                  as <span className="text-text-bright">{roleSummary(roles)}</span>
                </>
              ) : (
                "role not specified"
              )}
            </p>
            <p className="mt-0.5 text-xs text-text-dim">
              Invited by{" "}
              <PlayerLink
                profileId={invitation.invitedByProfileId}
                className="text-brand hover:underline"
              >
                {invitation.invitedBy?.name ?? "the team's captain"}
              </PlayerLink>
              {invitation.invitedAt && ` · ${fmtKickoff(invitation.invitedAt)}`}
            </p>
            {invitation.rulebookUrl && (
              <p className="mt-1 text-xs">
                <a
                  href={invitation.rulebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-brand no-underline hover:underline"
                >
                  <BookOpen size={12} aria-hidden="true" />
                  Read the league rulebook
                </a>
              </p>
            )}
          </div>

          <InvitationStatusPill status={invitation.status} perspective="invitee" />
        </div>

        {pending && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              type="button"
              disabled={respond.isPending || locked}
              onClick={() => respond.mutate("accepted")}
            >
              <Check size={14} aria-hidden="true" />
              Accept
            </Button>
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={respond.isPending || locked}
              onClick={() => respond.mutate("declined")}
            >
              <X size={14} aria-hidden="true" />
              Decline
            </Button>
            {locked && application && (
              <span className="text-xs text-text-dim">
                This application is already with league staff and can no longer be changed.
              </span>
            )}
          </div>
        )}

        {!pending && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-dim">
            {invitation.status === "revoked"
              ? "The captain took you off this roster."
              : invitation.respondedAt
                ? `You answered ${fmtKickoff(invitation.respondedAt)}.`
                : null}
            {application && <ApplicationStatusPill status={application.status} />}
          </div>
        )}

        {needsRiotVerification &&
          playingRole &&
          (invitation.status === "accepted" || invitation.status === "pending") && (
            <p className="mt-2.5 text-xs text-ccs-orange">
              Next step: verify a Riot account in{" "}
              <Link to="/settings/connections" className="text-brand no-underline hover:underline">
                Settings &rarr; Connections
              </Link>{" "}
              so your captain can submit this roster.
            </p>
          )}

        {invitation.status === "declined" && (
          <p className="mt-2 text-xs text-text-dim">
            Changed your mind? Ask the captain to invite you again.
          </p>
        )}

        <ErrorLine message={respond.isError ? errorMessage(respond.error) : null} />
      </div>
    </div>
  );
}
