/**
 * Inviting somebody to a proposed team: find them in the CCS Discord, pick their roles, send.
 *
 * Three modes share this panel:
 *  - New teammate: search the CCS Discord guild, pick roles, and send via `discordUserId`. After
 *    sending, the search clears and the panel stays open so a captain can invite a whole roster in
 *    one pass without reopening the form.
 *  - Self-add (`selfProfileId`): skip Discord search completely and send via `profileId`, which the
 *    server auto-accepts immediately.
 *  - Role edit / re-invite (`editing`): target the existing member by `profileId`. Editing another
 *    member returns their invitation to `pending`; editing yourself stays `accepted`.
 */

import { useId, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Search, UserCheck, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { ErrorLine } from "../admin/adminUi";
import { LABEL_CLASS } from "../stats/FilterBar";
import { CopyAction } from "../CopyAction";
import { discordAvatarUrl, memberLabel, ROLE_LABEL, STARTER_ROLES } from "./applyUi";
import { useDebounced } from "../../hooks/useDebounced";
import { DISCORD_INVITE } from "../../lib/siteLinks";
import { queryRoots } from "../../lib/queries";
import {
  errorMessage,
  inviteMember,
  refusalOf,
  searchGuildMembers,
  SUB_ORDINAL_MAX,
  type ApplicationMember,
  type GuildMemberCandidate,
  type MemberRoleAssignment,
  type TeamMemberRole,
} from "../../lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PlayerAvatar } from "../players/PlayerIdentity";
import { TooltipHint } from "../TooltipHint";

interface Props {
  conf: string;
  applicationId: number;
  /** Everyone already on the application, so search results and slot hints know who is assigned. */
  members: readonly ApplicationMember[];
  /** Signed-in captain's profile ID, so editing their own roles skips the re-ask warning. */
  myProfileId?: number | null;
  /** When set (without `editing`), adds the captain directly via `profileId` without Discord search. */
  selfProfileId?: number;
  /** Optional role pre-selected when opened from an empty starter slot. */
  initialRole?: TeamMemberRole;
  /**
   * When set, edits an existing member's roles (or re-invites a declined member) instead of
   * searching for a new person.
   */
  editing?: ApplicationMember;
  /** Called after each successful send. Receives `keepOpen: true` during continuous new invites. */
  onDone: (message: string, opts?: { keepOpen?: boolean }) => void;
  onCancel: () => void;
}

export function InviteMember({
  conf,
  applicationId,
  members,
  myProfileId = null,
  selfProfileId,
  initialRole,
  editing,
  onDone,
  onCancel,
}: Props) {
  const qc = useQueryClient();
  const invite = DISCORD_INVITE;

  const isSelfAdd = editing === undefined && selfProfileId !== undefined;
  const isSelfEdit = editing !== undefined && myProfileId !== null && editing.profileId === myProfileId;
  const isDeclinedReinvite = editing !== undefined && editing.status === "declined";

  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<GuildMemberCandidate | null>(null);
  const [roles, setRoles] = useState<TeamMemberRole[]>(
    editing ? editing.roles.map(r => r.role) : initialRole ? [initialRole] : [],
  );
  const [copyError, setCopyError] = useState<string | null>(null);

  const query = useDebounced(term, 300).trim();

  const { data: results, isFetching, error: searchError } = useQuery({
    queryKey: ["applications", "memberSearch", conf, applicationId, query] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      searchGuildMembers(conf, applicationId, query, { signal }),
    enabled: editing === undefined && !isSelfAdd && query.length >= 2,
    staleTime: 30_000,
  });

  // Starter lanes already held by another accepted or pending member, for gentle inline hints.
  const occupiedPositions = useMemo(() => {
    const map: Partial<Record<TeamMemberRole, string>> = {};
    for (const member of members) {
      if (editing && member.id === editing.id) continue;
      if (member.status !== "accepted" && member.status !== "pending") continue;
      for (const assignment of member.roles) {
        if ((STARTER_ROLES as readonly string[]).includes(assignment.role) && !map[assignment.role]) {
          map[assignment.role] = memberLabel(member);
        }
      }
    }
    return map;
  }, [members, editing]);

  const send = useMutation({
    mutationFn: () => {
      const assignments: MemberRoleAssignment[] = roles.map(role => ({
        role,
        ordinal: role === "sub" ? nextSubOrdinal(members, editing) : 0,
      }));
      if (editing) {
        return inviteMember(conf, applicationId, { profileId: editing.profileId, roles: assignments });
      }
      if (isSelfAdd && selfProfileId !== undefined) {
        return inviteMember(conf, applicationId, { profileId: selfProfileId, roles: assignments });
      }
      return inviteMember(conf, applicationId, {
        discordUserId: picked?.userId ?? "",
        roles: assignments,
      });
    },
    onSuccess: async (member: ApplicationMember) => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });

      if (isSelfAdd) {
        onDone("Added yourself to the roster.");
        return;
      }
      if (isSelfEdit) {
        onDone("Saved your roles.");
        return;
      }

      const label = member.name ?? picked?.displayName ?? "them";
      const message =
        member.dmStatus === "failed"
          ? `Invited ${label}, but the Discord DM didn't send. They'll still see it on the site.`
          : `Invited ${label}.`;

      if (editing) {
        onDone(message);
        return;
      }

      // Keep the panel open for new teammates so a captain can invite the full roster in one pass.
      setPicked(null);
      setTerm("");
      setRoles([]);
      onDone(message, { keepOpen: true });
    },
  });

  const refusal = send.isError ? refusalOf(send.error) : null;
  const canSend = roles.length > 0 && (editing !== undefined || isSelfAdd || picked !== null);

  const heading = isSelfAdd
    ? "Add yourself to the roster"
    : isDeclinedReinvite
      ? `Re-invite ${memberLabel(editing)}`
      : editing
        ? isSelfEdit
          ? "Edit your roles"
          : `Change ${memberLabel(editing)}'s roles`
        : "Invite a player";

  const submitLabel = send.isPending
    ? isSelfAdd || isSelfEdit
      ? "Saving…"
      : "Sending…"
    : isSelfAdd
      ? "Add myself to roster"
      : isSelfEdit
        ? "Save my roles"
        : isDeclinedReinvite
          ? "Send new invitation"
          : editing
            ? "Save roles and re-ask"
            : "Send invitation";

  return (
    <div className="rounded-lg border border-border bg-bg3 p-4">
      <p className="font-heading text-sm text-text-bright">{heading}</p>

      {isSelfAdd ? (
        <p className="mt-1.5 text-xs text-text-secondary">
          Pick the roles you&apos;re taking on this team. Your own roster spot is accepted right away.
        </p>
      ) : editing && !isSelfEdit && !isDeclinedReinvite ? (
        <p className="mt-2 text-xs text-ccs-orange">
          Changing somebody&apos;s roles asks them again. Their invitation returns to pending until
          they accept the new roles.
        </p>
      ) : editing ? null : (
        <Label className="mb-1 mt-3" htmlFor={`search-${applicationId}`}>
          Find them in the CCS Discord
        </Label>
      )}

      {editing || isSelfAdd ? null : picked ? (
        <div className="flex items-center gap-2.5 rounded-md border border-brand/50 bg-bg2 px-3 py-2">
          <CandidateFace candidate={picked} />
          <span className="min-w-0 flex-1 truncate text-sm text-text-bright">
            {picked.displayName}
            <span className="ml-2 text-xs text-text-dim">@{picked.username}</span>
          </span>
          <TooltipHint content="Pick somebody else">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => setPicked(null)}
            >
              <X size={13} aria-hidden="true" />
              Change
            </Button>
          </TooltipHint>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim"
            />
            <Input
              id={`search-${applicationId}`}
              value={term}
              onChange={e => setTerm(e.target.value)}
              placeholder="Discord name or username"
              autoComplete="off"
              className="pl-8"
            />
          </div>

          {term.trim().length > 0 && query.length < 2 && (
            <p className="mt-1.5 text-xs text-text-dim">Keep typing (two characters minimum).</p>
          )}
          {isFetching && <p className="mt-1.5 text-xs text-text-dim">Searching Discord…</p>}
          {searchError && (
            <ErrorLine
              message={`Couldn't search Discord: ${errorMessage(searchError)}. The bot may be offline; the rest of this form still works.`}
            />
          )}
          {results && results.length > 0 && (
            <ul className="mt-2 max-h-56 overflow-y-auto rounded-md border border-border">
              {results.map(candidate => {
                const already = members.some(
                  m =>
                    (m.handle !== null && m.handle.toLowerCase() === candidate.username.toLowerCase()) ||
                    (m.handle === null &&
                      m.name !== null &&
                      m.name.toLowerCase() === candidate.displayName.toLowerCase()),
                );
                return (
                  <li key={candidate.userId}>
                    <button
                      type="button"
                      onClick={() => {
                        setPicked(candidate);
                        setTerm("");
                      }}
                      className="flex w-full items-center gap-2.5 border-none bg-transparent px-3 py-2 text-left text-sm text-text hover:bg-bg-input"
                    >
                      <CandidateFace candidate={candidate} />
                      <span className="min-w-0 flex-1 truncate">
                        {candidate.displayName}
                        <span className="ml-2 text-xs text-text-dim">@{candidate.username}</span>
                      </span>
                      {already && (
                        <span className="shrink-0 text-[10px] text-text-dim">
                          already on roster
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {results && results.length === 0 && query.length >= 2 && !isFetching && (
            <div className="mt-1.5 rounded-md border border-border bg-bg2 px-3 py-2">
              <p className="text-xs text-text-secondary">
                Nobody in the CCS Discord matches that. They have to join the server before you can
                invite them. Send them the link, then search again once they&apos;re in.
              </p>
              {invite && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <a
                    href={invite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-brand no-underline hover:text-text-bright"
                  >
                    {invite}
                  </a>
                  <CopyAction
                    text={invite}
                    title="Copy CCS Discord invite link"
                    label="Copy"
                    message="Discord invite link copied."
                    onReport={msg => {
                      setCopyError(null);
                      toast.success(msg);
                    }}
                    onError={setCopyError}
                  />
                </div>
              )}
              <ErrorLine message={copyError} />
            </div>
          )}
        </>
      )}

      <RolePicker
        roles={roles}
        occupiedPositions={occupiedPositions}
        onToggle={role =>
          setRoles(current =>
            current.includes(role) ? current.filter(r => r !== role) : [...current, role],
          )
        }
      />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={!canSend || send.isPending}
          onClick={() => send.mutate()}
        >
          {isSelfAdd ? (
            <UserCheck size={15} aria-hidden="true" />
          ) : isSelfEdit ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <UserPlus size={15} aria-hidden="true" />
          )}
          {submitLabel}
        </Button>
        <Button variant="outline" type="button" onClick={onCancel}>
          {editing || isSelfAdd ? "Cancel" : "Done"}
        </Button>
      </div>

      {(picked !== null || editing !== undefined || isSelfAdd) && roles.length === 0 && (
        <p className="mt-2 text-xs text-text-dim">Pick at least one role.</p>
      )}

      <ErrorLine
        message={refusal ? refusal.message : send.isError ? errorMessage(send.error) : null}
      />
    </div>
  );
}

function CandidateFace({ candidate }: { candidate: GuildMemberCandidate }) {
  return (
    <PlayerAvatar
      src={discordAvatarUrl(candidate.userId, candidate.avatar)}
      fallback={
        <span className="font-heading text-[11px] text-text-secondary">
          {candidate.displayName.slice(0, 1)}
        </span>
      }
    />
  );
}

function nextSubOrdinal(
  members: readonly ApplicationMember[],
  editing?: ApplicationMember,
): number {
  const own = editing?.roles.find(r => r.role === "sub");
  if (own) return own.ordinal;

  const taken = new Set(
    members
      .filter(m => m.id !== editing?.id && (m.status === "accepted" || m.status === "pending"))
      .flatMap(m => m.roles.filter(r => r.role === "sub").map(r => r.ordinal)),
  );
  for (let ordinal = 0; ordinal <= SUB_ORDINAL_MAX; ordinal++) {
    if (!taken.has(ordinal)) return ordinal;
  }
  return 0;
}

interface RolePickerProps {
  roles: readonly TeamMemberRole[];
  onToggle: (role: TeamMemberRole) => void;
  /** Optional map of starter roles currently held by another accepted/pending member. */
  occupiedPositions?: Partial<Record<TeamMemberRole, string>>;
  /**
   * What to say under a ticked Owner. The default is written to the captain; the site admin's
   * import form passes its own or `null`.
   */
  ownerNote?: ReactNode;
}

const CAPTAIN_OWNER_NOTE =
  "Every team needs one owner. Assigning a new owner moves any previous owner to Contact when they accept. Control of this application still stays with you.";

export function RolePicker({
  roles,
  onToggle,
  occupiedPositions,
  ownerNote = CAPTAIN_OWNER_NOTE,
}: RolePickerProps) {
  const playing = roles.find(
    role => role === "sub" || (STARTER_ROLES as readonly string[]).includes(role),
  );

  const groupId = useId();
  const extras: string[] = (["owner", "contact"] as const).filter(role => roles.includes(role));
  const occupiedSelected = playing ? occupiedPositions?.[playing] : undefined;

  return (
    <div className="mt-4">
      <span id={`${groupId}-position`} className={LABEL_CLASS}>Position</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={1.5}
        value={playing ?? ""}
        onValueChange={next => {
          if (playing) onToggle(playing);
          if (next) onToggle(next as TeamMemberRole);
        }}
        aria-labelledby={`${groupId}-position`}
        className="flex-wrap"
      >
        {[...STARTER_ROLES, "sub" as const].map(role => {
          const holder = occupiedPositions?.[role];
          const item = (
            <ToggleGroupItem key={role} value={role}>
              {ROLE_LABEL[role]}
              {holder && (
                <span className="ml-1 inline-block size-1.5 rounded-full bg-ccs-orange" aria-hidden="true" />
              )}
            </ToggleGroupItem>
          );
          return holder ? (
            <TooltipHint key={role} content={`Currently assigned to ${holder}`}>
              {item}
            </TooltipHint>
          ) : (
            item
          );
        })}
      </ToggleGroup>

      {occupiedSelected && (
        <p className="mt-1.5 text-xs text-ccs-orange">
          {ROLE_LABEL[playing!]} is already assigned to {occupiedSelected}. You&apos;ll need to
          reassign or remove one of them before submitting.
        </p>
      )}
      {playing === "sub" && (
        <p className="mt-1.5 text-xs text-text-dim">Up to five substitutes.</p>
      )}

      <span id={`${groupId}-also`} className={`${LABEL_CLASS} mt-4`}>Team staff roles</span>
      <ToggleGroup
        type="multiple"
        variant="outline"
        size="sm"
        spacing={1.5}
        value={extras}
        onValueChange={next => {
          const changed = (["owner", "contact"] as const).find(
            role => next.includes(role) !== extras.includes(role),
          );
          if (changed) onToggle(changed);
        }}
        aria-labelledby={`${groupId}-also`}
        className="flex-wrap"
      >
        {(["owner", "contact"] as const).map(role => (
          <ToggleGroupItem key={role} value={role}>
            {ROLE_LABEL[role]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {roles.includes("owner") && ownerNote !== null && (
        <p className="mt-1.5 text-xs text-text-dim">{ownerNote}</p>
      )}
    </div>
  );
}
