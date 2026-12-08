/**
 * One of the caller's own team applications, in whatever state it is in.
 *
 * Editable only while it is `draft` or `rejected` (upstream's `getOwnedDraft`). Saving a rejected
 * application returns it to `draft` and clears the previous decision.
 *
 * The readiness checklist mirrors upstream's `publicationIssues` (including the required single
 * owner, two contacts, five starters, at most five subs, no pending invites, and verified Riot
 * accounts for every playing member) plus the two client confirmations (rules and Discord ticket).
 * The API's submit `409` remains authoritative.
 */

import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  ExternalLink,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorLine } from "../admin/adminUi";
import { LABEL_CLASS } from "../stats/FilterBar";
import { PlayerLink } from "../profile/PlayerLink";
import { ConfirmButton } from "../ConfirmButton";
import { CopyAction } from "../CopyAction";
import { OpggLink } from "../OpggLink";
import { TooltipHint } from "../TooltipHint";
import { DiscordHandleCopy } from "../players/DiscordHandleCopy";
import { PlayerAvatar } from "../players/PlayerIdentity";
import { ApplicationForm, RulesAcknowledgement, TicketAcknowledgement } from "./ApplicationForm";
import { InviteMember } from "./InviteMember";
import {
  ApplicationDetailsBlock,
  ApplicationStatusPill,
  ApplicationTeamHeader,
  InvitationStatusPill,
  isPlaying,
  memberLabel,
  RankChip,
  ROLE_LABEL,
  roleSummary,
  STARTER_ROLES,
} from "./applyUi";
import { queryRoots } from "../../lib/queries";
import { fmtKickoff } from "../../lib/utils";
import {
  errorMessage,
  readApplicationDetails,
  refreshApplicationAccounts,
  refusalOf,
  replaceApplication,
  revokeInvitation,
  submitApplication,
  withdrawApplication,
  writeApplicationDetails,
  type ApplicationDetails,
  type ApplicationMember,
  type TeamApplication,
  type TeamMemberRole,
} from "../../lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const EDITABLE = new Set(["draft", "rejected"]);

type InvitePanelState =
  | null
  | { kind: "new"; initialRole?: TeamMemberRole }
  | { kind: "self" }
  | { kind: "edit"; member: ApplicationMember };

interface Props {
  application: TeamApplication;
  /** The signed-in profile, so the card knows whether it is the applicant's copy or a member's. */
  myProfileId: number | null;
  /** Whether intake is currently open for this conference. Defaults to true when unknown. */
  applicationsOpen?: boolean;
  /** Whether this conference is publicly listed (controls whether published team link is clickable). */
  listed?: boolean;
  /** Explicit rulebook URL if already loaded by the parent page. */
  rulebookUrl?: string | null;
  onSaved: (message: string) => void;
}

export function ApplicationCard({
  application,
  myProfileId,
  applicationsOpen = true,
  listed = true,
  rulebookUrl,
  onSaved,
}: Props) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState<InvitePanelState>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const conf = application.conf;
  const owned = myProfileId !== null && application.submittedByProfileId === myProfileId;
  const editable = owned && EDITABLE.has(application.status);
  const canEditOpen = editable && applicationsOpen;
  // Hide revoked members from applicants; keep declined members so captains see who said no.
  const members = (application.members ?? []).filter(m => m.status !== "revoked");
  const isCaptainOnRoster =
    myProfileId !== null && members.some(m => m.profileId === myProfileId);
  const hasPendingInvites = members.some(m => m.status === "pending");
  const hasVerifiedPlayers = members.some(
    m => m.status === "accepted" && isPlaying(m.roles) && m.riot.verifiedAccounts > 0,
  );
  const invitePageUrl =
    typeof window !== "undefined" ? `${window.location.origin}/team-invitations` : "/team-invitations";

  const submit = useMutation({
    mutationFn: () => submitApplication(conf, application.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved(`${application.teamName} is with the league staff now.`);
    },
  });

  const withdraw = useMutation({
    mutationFn: () => withdrawApplication(conf, application.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved(`Withdrew ${application.teamName}.`);
    },
  });

  const refresh = useMutation({
    mutationFn: () => refreshApplicationAccounts(conf, application.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved("Ranks updated.");
    },
  });

  // Persists the Rules or Discord Ticket confirmation checkboxes directly from the Submit panel
  // without forcing the captain back into "Edit team details".
  const saveConfirmation = useMutation({
    mutationFn: (patch: Partial<Pick<ApplicationDetails, "rulesAcknowledged" | "ticketOpened">>) => {
      const current = readApplicationDetails(application.applicationMetadata);
      return replaceApplication(conf, application.id, {
        name: application.teamName,
        code: application.teamCode,
        logo: application.logo,
        color: application.color,
        colorSecondary: application.colorSecondary,
        applicationMetadata: writeApplicationDetails(application.applicationMetadata, {
          ...current,
          ...patch,
        }),
        message: application.applicantMessage,
      });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
    },
  });

  const checkForUpdates = async () => {
    setCheckingUpdates(true);
    try {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const details = readApplicationDetails(application.applicationMetadata);
  const blockers = readinessBlockers(members, details, myProfileId);
  const submitRefusal = submit.isError ? refusalOf(submit.error) : null;

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-bg2">
      <ApplicationTeamHeader team={application} />

      <div className="p-5">
        <StatusNote application={application} owned={owned} listed={listed} />

        {editable && !applicationsOpen && (
          <Alert className="mt-4 border-ccs-orange/40 bg-ccs-orange/10">
            <AlertCircle size={15} className="text-ccs-orange" aria-hidden="true" />
            <AlertDescription className="text-text-secondary">
              Applications are closed for this league, so this draft can no longer be submitted.
              Contact league staff on Discord if you need help.
            </AlertDescription>
          </Alert>
        )}

        {!editing && application.applicantMessage && (
          <div className="mt-4 rounded-md border border-border bg-bg3 p-3">
            <span className={LABEL_CLASS}>Note for the league staff</span>
            <p className="whitespace-pre-wrap text-sm text-text-secondary">
              {application.applicantMessage}
            </p>
          </div>
        )}

        {!editing && <ApplicationDetailsBlock details={details} />}

        {editable && (
          <div className="mt-5">
            {editing ? (
              <ApplicationForm
                conf={conf}
                application={application}
                onDone={message => {
                  setEditing(false);
                  onSaved(message);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <Button variant="outline" type="button" onClick={() => setEditing(true)}>
                <Pencil size={15} aria-hidden="true" />
                Edit team details
              </Button>
            )}
          </div>
        )}

        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-heading text-sm text-text-bright">Roster</h3>
              {application.links && (
                <OpggLink links={application.links} team={application.teamName} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasPendingInvites && (
                <CopyAction
                  text={invitePageUrl}
                  title="Copy the team invitations page link to share with your players"
                  label="Copy invite link"
                  message="Invite page link copied."
                  onReport={msg => {
                    setCopyError(null);
                    toast.success(msg);
                  }}
                  onError={setCopyError}
                />
              )}
              {(editable || application.status === "submitted") && (
                <Button
                  variant="quiet"
                  size="inline"
                  type="button"
                  onClick={() => void checkForUpdates()}
                  disabled={checkingUpdates}
                >
                  <RefreshCw
                    size={13}
                    aria-hidden="true"
                    className={checkingUpdates ? "animate-spin" : ""}
                  />
                  {checkingUpdates ? "Refreshing…" : "Check updates"}
                </Button>
              )}
              {application.status !== "published" && hasVerifiedPlayers && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => refresh.mutate()}
                  disabled={refresh.isPending}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {refresh.isPending ? "Checking…" : "Refresh ranks"}
                </Button>
              )}
              {canEditOpen && !isCaptainOnRoster && myProfileId !== null && inviting === null && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => setInviting({ kind: "self" })}
                >
                  <UserCheck size={14} aria-hidden="true" />
                  Add myself
                </Button>
              )}
              {canEditOpen && inviting === null && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => setInviting({ kind: "new" })}
                >
                  <UserPlus size={14} aria-hidden="true" />
                  Invite a player
                </Button>
              )}
            </div>
          </div>
          <ErrorLine message={refresh.isError ? errorMessage(refresh.error) : copyError} />

          {application.members !== undefined && editable && (
            <SlotChecklist
              members={members}
              canInvite={canEditOpen}
              onPickRole={role => setInviting({ kind: "new", initialRole: role })}
            />
          )}

          {application.members === undefined ? (
            <p className="mt-2 text-sm text-text-dim">
              This deployment isn&apos;t serving the roster yet.
            </p>
          ) : (
            <RosterList
              conf={conf}
              applicationId={application.id}
              members={members}
              editable={canEditOpen}
              myProfileId={myProfileId}
              invitePageUrl={invitePageUrl}
              onEdit={member => setInviting({ kind: "edit", member })}
              onSaved={onSaved}
            />
          )}

          {inviting !== null && (
            <div className="mt-3">
              <InviteMember
                key={
                  inviting.kind === "edit"
                    ? `edit-${inviting.member.id}`
                    : inviting.kind === "self"
                      ? "self"
                      : `new-${inviting.initialRole ?? "any"}`
                }
                conf={conf}
                applicationId={application.id}
                members={members}
                myProfileId={myProfileId}
                selfProfileId={inviting.kind === "self" && myProfileId !== null ? myProfileId : undefined}
                initialRole={inviting.kind === "new" ? inviting.initialRole : undefined}
                editing={inviting.kind === "edit" ? inviting.member : undefined}
                onDone={(message, opts) => {
                  if (!opts?.keepOpen) setInviting(null);
                  onSaved(message);
                }}
                onCancel={() => setInviting(null)}
              />
            </div>
          )}
        </div>

        {editable && (
          <div className="mt-6 border-t border-border pt-4">
            <div className="mb-4 flex flex-col gap-3 rounded-md border border-border bg-bg3 p-3.5">
              <span className={LABEL_CLASS}>Confirmations before submitting</span>
              <RulesAcknowledgement
                conf={conf}
                rulebookUrl={rulebookUrl}
                checked={details.rulesAcknowledged}
                disabled={saveConfirmation.isPending}
                onChange={checked => saveConfirmation.mutate({ rulesAcknowledged: checked })}
              />
              <TicketAcknowledgement
                checked={details.ticketOpened}
                disabled={saveConfirmation.isPending}
                onChange={checked => saveConfirmation.mutate({ ticketOpened: checked })}
              />
              <ErrorLine
                message={saveConfirmation.isError ? errorMessage(saveConfirmation.error) : null}
              />
            </div>

            {blockers.length > 0 && (
              <div className="mb-3">
                <span className={LABEL_CLASS}>Before you can submit</span>
                <ul className="flex flex-col gap-1">
                  {blockers.map(blocker => (
                    <li
                      key={blocker.key}
                      className="flex items-start gap-2 text-sm text-text-secondary"
                    >
                      <X size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ccs-orange" />
                      <span>{blocker.content}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {blockers.length === 0 && (
              <p className="mb-3 flex items-center gap-2 text-sm text-ccs-green">
                <Check size={15} aria-hidden="true" />
                Your application is ready to submit.
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={
                  !applicationsOpen ||
                  submit.isPending ||
                  saveConfirmation.isPending ||
                  blockers.length > 0
                }
                onClick={() => submit.mutate()}
              >
                <Send size={15} aria-hidden="true" />
                {submit.isPending ? "Submitting…" : "Submit for review"}
              </Button>
              <ConfirmButton
                title={`Withdraw ${application.teamName}?`}
                description="This deletes the application. There's no reopening it, so getting back in means starting a new one from scratch, and everyone you invited would have to be invited again."
                confirmLabel="Withdraw"
                onConfirm={() => withdraw.mutate()}
                disabled={withdraw.isPending}
                trigger={
                  <Button variant="destructive" type="button">
                    <Trash2 size={15} aria-hidden="true" />
                    Withdraw
                  </Button>
                }
              />
            </div>

            {submitRefusal && (
              <div role="alert" className="mt-3">
                <p className="text-sm text-ccs-red">{submitRefusal.message}</p>
                {submitRefusal.issues.length > 0 && (
                  <ul className="mt-1.5 list-disc pl-5 text-xs text-ccs-red">
                    {submitRefusal.issues.map(issue => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {submit.isError && !submitRefusal && <ErrorLine message={errorMessage(submit.error)} />}
            <ErrorLine message={withdraw.isError ? errorMessage(withdraw.error) : null} />
          </div>
        )}
      </div>
    </section>
  );
}

/** Compact visual summary of required roster slots, with one-click invite on empty lanes. */
function SlotChecklist({
  members,
  canInvite,
  onPickRole,
}: {
  members: readonly ApplicationMember[];
  canInvite: boolean;
  onPickRole: (role: TeamMemberRole) => void;
}) {
  const active = members.filter(m => m.status === "accepted" || m.status === "pending");
  const accepted = members.filter(m => m.status === "accepted");
  const ownerCount = accepted.filter(m => m.roles.some(r => r.role === "owner")).length;
  const contactCount = accepted.filter(m => m.roles.some(r => r.role === "contact")).length;
  const subCount = accepted.filter(m => m.roles.some(r => r.role === "sub")).length;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {STARTER_ROLES.map(role => {
        const holder = active.find(m => m.roles.some(r => r.role === role));
        const ready =
          holder?.status === "accepted" && holder.riot.verifiedAccounts > 0;
        const needsWork =
          holder !== undefined &&
          (holder.status === "pending" || holder.riot.verifiedAccounts === 0);

        const tone = ready
          ? "border-ccs-green/40 bg-ccs-green/10 text-ccs-green"
          : needsWork
            ? "border-ccs-orange/40 bg-ccs-orange/10 text-ccs-orange"
            : "border-dashed border-border text-text-dim hover:border-brand hover:text-text-bright";

        const stateText = ready
          ? `${ROLE_LABEL[role]}: ${memberLabel(holder)} (ready)`
          : holder?.status === "pending"
            ? `${ROLE_LABEL[role]}: ${memberLabel(holder)} (waiting for response)`
            : holder
              ? `${ROLE_LABEL[role]}: ${memberLabel(holder)} (needs verified Riot account)`
              : `Click to invite ${ROLE_LABEL[role]}`;

        if (!holder && canInvite) {
          return (
            <TooltipHint key={role} content={stateText}>
              <button
                type="button"
                onClick={() => onPickRole(role)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-heading text-[11px] transition-colors ${tone}`}
              >
                <UserPlus size={11} aria-hidden="true" />
                {ROLE_LABEL[role]}
              </button>
            </TooltipHint>
          );
        }

        return (
          <TooltipHint key={role} content={stateText}>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-heading text-[11px] ${tone}`}
            >
              {ready && <Check size={11} aria-hidden="true" />}
              {ROLE_LABEL[role]}
            </span>
          </TooltipHint>
        );
      })}

      <span
        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-heading text-[11px] ${
          ownerCount === 1
            ? "border-ccs-green/40 bg-ccs-green/10 text-ccs-green"
            : "border-border text-text-dim"
        }`}
      >
        Owner {ownerCount}/1
      </span>
      <span
        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-heading text-[11px] ${
          contactCount >= 2
            ? "border-ccs-green/40 bg-ccs-green/10 text-ccs-green"
            : "border-border text-text-dim"
        }`}
      >
        Contacts {contactCount}/2
      </span>
      {subCount > 0 && (
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-heading text-[11px] ${
            subCount <= 5
              ? "border-border text-text-secondary"
              : "border-ccs-red/50 text-ccs-red"
          }`}
        >
          Subs {subCount}/5
        </span>
      )}
    </div>
  );
}

function StatusNote({
  application,
  owned,
  listed,
}: {
  application: TeamApplication;
  owned: boolean;
  listed: boolean;
}) {
  const note = (() => {
    if (!owned) {
      return `${application.submittedBy?.name ?? "Someone else"} runs this application. You're on the roster.`;
    }
    switch (application.status) {
      case "draft":
        return "This is still a draft. Fill in the roster, then submit it for review once players accept and verify their account.";
      case "submitted":
        return "League staff are reviewing it. You can't change it while they have it.";
      case "approved":
        return "Approved. Welcome to the CCS.";
      case "rejected":
        return "Staff sent it back. Fix what they asked for and submit it again; saving any change reopens it as a draft.";
      case "published":
        return "Your team is in the league.";
    }
  })();

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <ApplicationStatusPill status={application.status} />
        <p className="text-sm text-text-secondary">{note}</p>
        {application.status === "published" &&
          application.publishedTeamId !== null &&
          application.publishedTeamId > 0 &&
          listed && (
            <Link
              to={`/teams/${application.publishedTeamId}`}
              className="inline-flex items-center gap-1 text-sm text-brand no-underline hover:underline"
            >
              View team page
              <ExternalLink size={13} aria-hidden="true" />
            </Link>
          )}
      </div>
      {application.decisionMessage && (
        <div className="mt-2 rounded-md border border-border bg-bg3 p-3">
          <span className={LABEL_CLASS}>From the league staff</span>
          <p className="whitespace-pre-wrap text-sm text-text">{application.decisionMessage}</p>
          {application.reviewedAt && (
            <p className="mt-1 text-xs text-text-dim">{fmtKickoff(application.reviewedAt)}</p>
          )}
        </div>
      )}
    </div>
  );
}

interface RosterProps {
  conf: string;
  applicationId: number;
  members: readonly ApplicationMember[];
  editable: boolean;
  myProfileId: number | null;
  invitePageUrl: string;
  onEdit: (member: ApplicationMember) => void;
  onSaved: (message: string) => void;
}

function RosterList({
  conf,
  applicationId,
  members,
  editable,
  myProfileId,
  invitePageUrl,
  onEdit,
  onSaved,
}: RosterProps) {
  const qc = useQueryClient();
  const [copyError, setCopyError] = useState<string | null>(null);

  const revoke = useMutation({
    mutationFn: (memberId: number) => revokeInvitation(conf, applicationId, memberId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved("Removed from the roster.");
    },
  });

  if (members.length === 0) {
    return (
      <p className="mt-2 text-sm text-text-dim">
        Nobody on the roster yet. Add yourself or invite your teammates above.
      </p>
    );
  }

  return (
    <>
      <ul className="mt-3 flex flex-col">
        {members.map(member => {
          const isDeclined = member.status === "declined";
          return (
            <li
              key={member.id}
              className="flex flex-wrap items-center gap-2.5 border-b border-border py-2.5 last:border-b-0"
            >
              <PlayerAvatar src={member.avatar} />
              <PlayerLink
                profileId={member.profileId}
                className="text-brand no-underline hover:underline"
              >
                {memberLabel(member)}
              </PlayerLink>
              {member.handle && (
                <DiscordHandleCopy handle={member.handle} onError={setCopyError} />
              )}
              {member.profileId === myProfileId && (
                <span className="text-[10px] text-text-dim">you</span>
              )}
              <span className="text-xs text-text-secondary">{roleSummary(member.roles)}</span>
              <InvitationStatusPill status={member.status} perspective="captain" />
              {isPlaying(member.roles) && <RankChip riot={member.riot} />}
              {member.status === "pending" && member.dmStatus === "failed" && (
                <span className="inline-flex items-center gap-1.5 text-xs text-ccs-orange">
                  <TooltipHint content="Their Discord DMs are probably closed. The invitation is still waiting in their website inbox.">
                    <span>DM failed (share invite link)</span>
                  </TooltipHint>
                  <CopyAction
                    text={invitePageUrl}
                    title="Copy team invitations link"
                    message="Invite page link copied."
                    onReport={msg => {
                      setCopyError(null);
                      toast.success(msg);
                    }}
                    onError={setCopyError}
                  />
                </span>
              )}
              {editable && (
                <span className="ml-auto flex gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => onEdit(member)}>
                    {isDeclined ? (
                      <>
                        <UserPlus size={13} aria-hidden="true" />
                        Re-invite
                      </>
                    ) : (
                      <>
                        <Pencil size={13} aria-hidden="true" />
                        Roles
                      </>
                    )}
                  </Button>
                  {/* Upstream revoke only accepts pending or accepted invitations; declined rows stay as history unless re-invited. */}
                  {!isDeclined && (
                    <ConfirmButton
                      title={`Remove ${memberLabel(member)}?`}
                      description={
                        member.status === "accepted"
                          ? "They've already accepted, so they'll be taken off the roster. You can invite them again afterwards."
                          : "Their invitation is canceled. You can invite them again afterwards."
                      }
                      confirmLabel="Remove"
                      onConfirm={() => revoke.mutate(member.id)}
                      disabled={revoke.isPending}
                      trigger={
                        <Button variant="destructive" size="sm" type="button">
                          <X size={13} aria-hidden="true" />
                          Remove
                        </Button>
                      }
                    />
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorLine message={revoke.isError ? errorMessage(revoke.error) : copyError} />
    </>
  );
}

interface BlockerItem {
  key: string;
  content: ReactNode;
}

function readinessBlockers(
  members: readonly ApplicationMember[],
  details: ApplicationDetails,
  myProfileId: number | null,
): BlockerItem[] {
  const blockers: BlockerItem[] = [];

  if (!details.rulesAcknowledged) {
    blockers.push({
      key: "rules",
      content: "Confirm you've read the league rules above.",
    });
  }
  if (!details.ticketOpened) {
    blockers.push({
      key: "ticket",
      content: "Open a team apps ticket in #ticket-questions on Discord and check the box above.",
    });
  }

  const accepted = members.filter(m => m.status === "accepted");
  const holds = (role: string) =>
    accepted.filter(m => m.roles.some(assignment => assignment.role === role));

  const waiting = members.filter(m => m.status === "pending");
  if (waiting.length > 0) {
    blockers.push({
      key: "pending",
      content:
        waiting.length === 1
          ? `${memberLabel(waiting[0])} hasn't answered yet. Wait for them, or remove them.`
          : `${waiting.length} people haven't answered yet. Wait for them, or remove them.`,
    });
  }

  const owners = holds("owner").length;
  if (owners === 0) {
    blockers.push({ key: "owner-missing", content: "Assign a team owner." });
  } else if (owners > 1) {
    blockers.push({ key: "owner-multi", content: "Only one person can be the team owner." });
  }

  const contacts = holds("contact").length;
  if (contacts === 0) {
    blockers.push({ key: "contacts-0", content: "The team needs two points of contact." });
  } else if (contacts === 1) {
    blockers.push({ key: "contacts-1", content: "Name a second point of contact." });
  }

  const missing = STARTER_ROLES.filter(role => holds(role).length === 0);
  if (missing.length > 0) {
    blockers.push({
      key: "starters-missing",
      content: `Still need a confirmed ${missing.map(role => ROLE_LABEL[role].toLowerCase()).join(", ")}.`,
    });
  }
  for (const role of STARTER_ROLES) {
    if (holds(role).length > 1) {
      blockers.push({
        key: `starter-dup-${role}`,
        content: `Two people are down as ${ROLE_LABEL[role].toLowerCase()}.`,
      });
    }
  }

  if (holds("sub").length > 5) {
    blockers.push({ key: "subs-max", content: "Five substitutes at most." });
  }

  const unlinked = accepted.filter(m => isPlaying(m.roles) && m.riot.verifiedAccounts === 0);
  const selfUnlinked = myProfileId !== null && unlinked.some(m => m.profileId === myProfileId);
  const othersUnlinked = unlinked.filter(m => m.profileId !== myProfileId);

  if (selfUnlinked) {
    blockers.push({
      key: "riot-self",
      content: (
        <>
          You need a verified Riot account. Add and verify one under{" "}
          <Link to="/settings/connections" className="text-brand no-underline hover:underline">
            Settings &rarr; Connections
          </Link>
          .
        </>
      ),
    });
  }
  if (othersUnlinked.length > 0) {
    blockers.push({
      key: "riot-others",
      content: (
        <>
          {othersUnlinked.map(memberLabel).join(", ")}{" "}
          {othersUnlinked.length === 1 ? "needs" : "need"} a verified Riot account. They can add
          and verify one under{" "}
          <Link to="/settings/connections" className="text-brand no-underline hover:underline">
            Settings &rarr; Connections
          </Link>
          .
        </>
      ),
    });
  }

  return blockers;
}
