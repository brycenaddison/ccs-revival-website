/**
 * League Admin -> Team Applications.
 *
 * Review queue, proactive conflict checks, team publication, and (for conference admins) the
 * league's intake notes editor in a dedicated tab so reviewers land directly on the queue.
 */

import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  Inbox,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PlayerLink } from "../../profile/PlayerLink";
import { LABEL_CLASS } from "../../stats/FilterBar";
import { ErrorLine } from "../../admin/adminUi";
import { MarkdownEditor } from "../../content/MarkdownEditor";
import { SettingsRow } from "../../settings/SettingsSection";
import { ConfirmButton } from "../../ConfirmButton";
import { OpggLink } from "../../OpggLink";
import { PillTabs } from "../../PillTabs";
import { TooltipHint } from "../../TooltipHint";
import { DiscordHandleCopy } from "../../players/DiscordHandleCopy";
import { PlayerAvatar } from "../../players/PlayerIdentity";
import { TeamLink } from "../TeamLink";
import {
  ApplicationDetailsBlock,
  ApplicationTeamHeader,
  InvitationStatusPill,
  isPlaying,
  memberLabel,
  RankChip,
  roleSummary,
  STARTER_ROLES,
} from "../../apply/applyUi";
import { useAdminAccess } from "../../../lib/adminAccess";
import { queries, queryRoots } from "../../../lib/queries";
import { rosterNames } from "../../../lib/roster";
import { fmtDay, fmtKickoff } from "../../../lib/utils";
import {
  errorMessage,
  hasScope,
  publishApplication,
  publishTeams,
  readApplicationDetails,
  refreshApplicationAccounts,
  refusalOf,
  reopenApplication,
  reviewApplication,
  saveLeagueInfo,
  APPLICATION_MESSAGE_MAX,
  type ApplicationStatus,
  type LeagueInfo,
  type PublicationResult,
  type TeamApplication,
  type TeamRecord,
} from "../../../lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const GROUPS: readonly { status: ApplicationStatus; label: string; note?: string; defaultCollapsed?: boolean }[] = [
  { status: "submitted", label: "Awaiting review", note: "Decide these before making the season public." },
  { status: "approved", label: "Approved", note: "No team row exists yet. Publish one from its card, or the whole group above." },
  { status: "rejected", label: "Changes needed", note: "The applicant can revise and resubmit while intake is open." },
  { status: "draft", label: "Drafts", note: "Not submitted. Visible here so intake activity is legible; there is nothing to review.", defaultCollapsed: true },
  { status: "published", label: "Published", defaultCollapsed: true },
];

type SectionTab = "queue" | "notes";
type StatusFilter = "all" | ApplicationStatus;

interface QueueConflicts {
  /** Application ID -> colliding team descriptions (duplicate case-insensitive tag). */
  duplicateTags: Map<number, string[]>;
  /** `${applicationId}:${profileId}` -> other team names where this profile plays. */
  duplicatePlayers: Map<string, string[]>;
}

/**
 * Cross-checks active applications (`submitted` and `approved`) against each other and already
 * published teams so reviewers catch tag and duplicate-player collisions before clicking Publish.
 */
function computeConflicts(
  applications: readonly TeamApplication[],
  publishedTeams: readonly TeamRecord[],
): QueueConflicts {
  const duplicateTags = new Map<number, string[]>();
  const duplicatePlayers = new Map<string, string[]>();

  const activeApps = applications.filter(
    a => a.status === "submitted" || a.status === "approved",
  );

  // Track tags across published teams + submitted/approved applications.
  const tagOwners = new Map<string, Array<{ appId: number | null; label: string }>>();
  for (const team of publishedTeams) {
    const key = team.code.toLowerCase();
    const list = tagOwners.get(key) ?? [];
    list.push({ appId: null, label: `${team.name} (${team.code}, published)` });
    tagOwners.set(key, list);
  }
  for (const app of activeApps) {
    const key = app.teamCode.toLowerCase();
    const list = tagOwners.get(key) ?? [];
    list.push({ appId: app.id, label: `${app.teamName} (${app.teamCode})` });
    tagOwners.set(key, list);
  }
  for (const owners of tagOwners.values()) {
    if (owners.length < 2) continue;
    for (const entry of owners) {
      if (entry.appId === null) continue;
      const others = owners
        .filter(o => o.appId !== entry.appId)
        .map(o => o.label);
      if (others.length > 0) duplicateTags.set(entry.appId, others);
    }
  }

  // Track playing profiles across published teams + submitted/approved applications.
  const playerTeams = new Map<number, Array<{ appId: number | null; label: string }>>();
  for (const team of publishedTeams) {
    const slots = [team.top, team.jg, team.mid, team.bot, team.sup, ...team.subs];
    for (const slot of slots) {
      if (!slot) continue;
      const list = playerTeams.get(slot.profileId) ?? [];
      list.push({ appId: null, label: `${team.name} (${team.code}, published)` });
      playerTeams.set(slot.profileId, list);
    }
  }
  for (const app of activeApps) {
    for (const member of app.members ?? []) {
      if (member.status !== "accepted" || !isPlaying(member.roles)) continue;
      const list = playerTeams.get(member.profileId) ?? [];
      list.push({ appId: app.id, label: `${app.teamName} (${app.teamCode})` });
      playerTeams.set(member.profileId, list);
    }
  }
  for (const [profileId, entries] of playerTeams.entries()) {
    if (entries.length < 2) continue;
    for (const entry of entries) {
      if (entry.appId === null) continue;
      const others = entries
        .filter(o => o.appId !== entry.appId)
        .map(o => o.label);
      if (others.length > 0) {
        duplicatePlayers.set(`${entry.appId}:${profileId}`, [...new Set(others)]);
      }
    }
  }

  return { duplicateTags, duplicatePlayers };
}

/** Replace raw `profile N` / `application N` tokens in server publication issues with real names. */
function formatRefusalIssues(
  issues: readonly string[],
  applications: readonly TeamApplication[],
  publishedTeams: readonly TeamRecord[],
): string[] {
  const names = rosterNames(publishedTeams);
  const appNames = new Map<number, string>();
  for (const app of applications) {
    appNames.set(app.id, `${app.teamName} (${app.teamCode})`);
    if (app.submittedBy?.name) names.set(app.submittedByProfileId, app.submittedBy.name);
    for (const member of app.members ?? []) {
      if (!names.has(member.profileId)) {
        names.set(member.profileId, memberLabel(member));
      }
    }
  }

  return issues.map(issue =>
    issue
      .replace(/\bprofile (\d+)\b/g, (match, idStr: string) => names.get(Number(idStr)) ?? match)
      .replace(/\bapplication (\d+)\b/g, (match, idStr: string) => appNames.get(Number(idStr)) ?? match),
  );
}

function csvCell(value: string): string {
  const escaped = value.replace(/"/g, "\"\"");
  return /[",\r\n]/.test(escaped) ? `"${escaped}"` : escaped;
}

function exportApplicationsCsv(conf: string, applications: readonly TeamApplication[]) {
  const header = [
    "Status",
    "Team",
    "Tag",
    "Organization",
    "Submitter",
    "Rules confirmed",
    "Ticket confirmed",
    "Submitted at",
    "Top",
    "Jungle",
    "Mid",
    "Bot",
    "Support",
    "Subs",
    "Contacts",
    "Owner",
  ];

  const rows = applications.map(app => {
    const details = readApplicationDetails(app.applicationMetadata);
    const accepted = (app.members ?? []).filter(m => m.status === "accepted");
    const fmtPerson = (m: NonNullable<TeamApplication["members"]>[number]) => {
      const rank = m.riot.rank?.label ?? (m.riot.verifiedAccounts === 0 ? "Unverified" : m.riot.cached ? "Unranked" : "Pending");
      const handle = m.handle ? ` (@${m.handle})` : "";
      return `${memberLabel(m)}${handle} [${rank}]`;
    };
    const byRole = (role: string) =>
      accepted.filter(m => m.roles.some(r => r.role === role)).map(fmtPerson).join("; ");

    return [
      app.status,
      app.teamName,
      app.teamCode,
      details.organizationName ?? "",
      app.submittedBy?.name ?? "",
      details.rulesAcknowledged ? "Yes" : "No",
      details.ticketOpened ? "Yes" : "No",
      app.submittedAt ?? "",
      byRole("top"),
      byRole("jg"),
      byRole("mid"),
      byRole("bot"),
      byRole("sup"),
      byRole("sub"),
      byRole("contact"),
      byRole("owner"),
    ].map(csvCell).join(",");
  });

  const csv = [header.map(csvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${conf}-applications.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function ApplicationsSection() {
  const { conf = "" } = useParams();
  const { isSiteAdmin, leagues } = useAdminAccess();
  const [tab, setTab] = useState<SectionTab>("queue");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");

  const { data, isPending, error } = useQuery(queries.applicationQueue(conf));
  const { data: publishedTeams } = useQuery(queries.teamsForConf(conf));
  const applications = data ?? [];
  const teams = publishedTeams ?? [];

  const canEditInfo = isSiteAdmin || hasScope(leagues.find(l => l.conf === conf), "admin");

  const conflicts = useMemo(
    () => computeConflicts(applications, teams),
    [applications, teams],
  );

  const counts = useMemo(() => {
    const out: Record<ApplicationStatus, number> = {
      submitted: 0,
      approved: 0,
      rejected: 0,
      draft: 0,
      published: 0,
    };
    for (const app of applications) out[app.status] += 1;
    return out;
  }, [applications]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return applications.filter(app => {
      if (statusFilter !== "all" && app.status !== statusFilter) return false;
      if (!q) return true;
      const details = readApplicationDetails(app.applicationMetadata);
      if (
        app.teamName.toLowerCase().includes(q) ||
        app.teamCode.toLowerCase().includes(q) ||
        (details.organizationName?.toLowerCase().includes(q) ?? false) ||
        (app.submittedBy?.name?.toLowerCase().includes(q) ?? false)
      ) {
        return true;
      }
      return (app.members ?? []).some(
        m =>
          (m.name?.toLowerCase().includes(q) ?? false) ||
          (m.handle?.toLowerCase().includes(q) ?? false),
      );
    });
  }, [applications, searchTerm, statusFilter]);

  if (isPending) return <p className="text-text-dim">Loading applications…</p>;

  return (
    <div className="flex flex-col gap-6">
      {error && <ErrorLine message={`Couldn't load the application queue: ${errorMessage(error)}`} />}

      {canEditInfo && <RulebookWarning conf={conf} />}

      {canEditInfo && (
        <PillTabs<SectionTab>
          label="Team applications view"
          selected={tab}
          onSelect={setTab}
          tabs={[
            {
              key: "queue",
              label: `Review queue (${applications.length})`,
              icon: Inbox,
            },
            {
              key: "notes",
              label: "Application notes",
              icon: FileText,
            },
          ]}
        />
      )}

      {tab === "notes" && canEditInfo ? (
        <ApplicationCopy conf={conf} onSaved={toast.success} />
      ) : (
        <>
          <SeasonPanel
            conf={conf}
            applications={applications}
            publishedTeams={teams}
            onSaved={toast.success}
          />

          {applications.length === 0 ? (
            <p className="text-text-dim">
              No applications yet. Once applications open for this season, the Apply Now button
              appears in the nav and teams land here.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg3 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <PillTabs<StatusFilter>
                    label="Filter applications by status"
                    selected={statusFilter}
                    onSelect={setStatusFilter}
                    tabs={[
                      { key: "all", label: `All (${applications.length})` },
                      { key: "submitted", label: `Awaiting review (${counts.submitted})` },
                      { key: "approved", label: `Approved (${counts.approved})` },
                      { key: "rejected", label: `Changes needed (${counts.rejected})` },
                      { key: "draft", label: `Drafts (${counts.draft})` },
                      { key: "published", label: `Published (${counts.published})` },
                    ]}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    onClick={() => {
                      exportApplicationsCsv(conf, filtered);
                      toast.success(`Exported ${filtered.length} applications to CSV.`);
                    }}
                  >
                    <Download size={14} aria-hidden="true" />
                    Export CSV
                  </Button>
                </div>

                <div className="relative max-w-sm">
                  <Search
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim"
                  />
                  <Input
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="Filter by team, tag, org, or player"
                    aria-label="Filter applications"
                    className="pl-8"
                  />
                </div>
              </div>

              {filtered.length === 0 ? (
                <p className="text-sm text-text-dim">No applications match that filter.</p>
              ) : (
                GROUPS.map(group => {
                  const rows = filtered.filter(a => a.status === group.status);
                  if (rows.length === 0) return null;
                  return (
                    <section key={group.status}>
                      <h3 className="font-display text-[18px] text-text-bright">
                        {group.label}
                        <span className="ml-2 font-body text-sm normal-case tracking-normal text-text-dim">
                          {rows.length}
                        </span>
                      </h3>
                      {group.note && <p className="mt-1 text-xs text-text-dim">{group.note}</p>}
                      <div className="mt-3 flex flex-col gap-3">
                        {rows.map(application => (
                          <ApplicationCard
                            key={application.id}
                            conf={conf}
                            application={application}
                            applications={applications}
                            publishedTeams={teams}
                            conflicts={conflicts}
                            defaultCollapsed={group.defaultCollapsed === true && statusFilter === "all"}
                            onSaved={toast.success}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function RulebookWarning({ conf }: { conf: string }) {
  const { data: draft, isPending } = useQuery(queries.manageLeagueInfo(conf));
  if (isPending || draft?.rulebookUrl) return null;

  const infoHref = `/league/${encodeURIComponent(conf)}/admin/info`;

  return (
    <div role="alert" className="rounded-lg border border-ccs-orange/40 bg-ccs-orange/10 p-4">
      <p className="font-heading text-sm text-text-bright">
        Applicants can&apos;t see your rulebook
      </p>
      <p className="mt-1.5 text-sm text-text-secondary">
        This league&apos;s Info page has no rulebook link, so the team application form has nothing
        to point its rules confirmation at.
      </p>
      <Link to={infoHref} className="mt-2 inline-block text-sm text-brand no-underline hover:underline">
        Add it on the Info page
      </Link>
    </div>
  );
}

// ----------------------------------------------------------- application copy

function ApplicationCopy({ conf, onSaved }: { conf: string; onSaved: (message: string) => void }) {
  const { data, isPending, error } = useQuery(queries.manageLeagueInfo(conf));
  if (isPending) return <p className="text-text-dim">Loading application notes…</p>;
  if (error) {
    return <ErrorLine message={`Couldn't load the application notes: ${errorMessage(error)}`} />;
  }
  return (
    <ApplicationCopyPanel
      key={`${conf}:${data?.updatedAt ?? "new"}`}
      conf={conf}
      info={data ?? null}
      onSaved={onSaved}
    />
  );
}

function ApplicationCopyPanel({
  conf,
  info,
  onSaved,
}: {
  conf: string;
  info: LeagueInfo | null;
  onSaved: (message: string) => void;
}) {
  const qc = useQueryClient();
  const stored = info?.applicationBody ?? "";
  const [text, setText] = useState(stored);
  const [editorReset, setEditorReset] = useState(0);
  const next = text.trim() === "" ? null : text;
  const dirty = next !== (info?.applicationBody ?? null);

  const save = useMutation({
    mutationFn: () =>
      saveLeagueInfo(conf, {
        title: info?.title ?? "League Information",
        body: info?.body ?? null,
        links: info?.links ?? [],
        rulebookUrl: info?.rulebookUrl ?? "",
        applicationBody: next,
        isPublished: info?.isPublished ?? false,
      }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.info }),
        qc.invalidateQueries({ queryKey: queryRoots.applications }),
      ]);
      onSaved(next === null ? "Application notes cleared." : "Application notes saved.");
    },
  });

  return (
    <form
      className="bg-bg3 border border-border rounded-lg p-4"
      onSubmit={event => {
        event.preventDefault();
        if (dirty && !save.isPending) save.mutate();
      }}
    >
      <SettingsRow
        label="Application notes"
        hint="Shown to every applicant on the registration form. Include anything a captain should read before they start a team. Markdown is supported. It is not part of the public Info page."
      >
        <MarkdownEditor
          value={text}
          onChange={setText}
          size="notes"
          preset="notes"
          resetKey={editorReset}
          placeholder={"## Before you apply\n\nRosters lock on week one…"}
          ariaLabel="Application notes"
        />
      </SettingsRow>
      <ErrorLine message={save.isError ? errorMessage(save.error) : null} />
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={!dirty || save.isPending}>
          {save.isPending ? "Saving…" : dirty ? "Save notes" : "Saved"}
        </Button>
        {dirty && (
          <Button
            variant="outline"
            type="button"
            disabled={save.isPending}
            onClick={() => {
              setText(stored);
              setEditorReset(value => value + 1);
            }}
          >
            Reset
          </Button>
        )}
      </div>
    </form>
  );
}

// -------------------------------------------------------------- season state

interface SeasonProps {
  conf: string;
  applications: readonly TeamApplication[];
  publishedTeams: readonly TeamRecord[];
  onSaved: (message: string) => void;
}

function SeasonPanel({ conf, applications, publishedTeams, onSaved }: SeasonProps) {
  const qc = useQueryClient();
  const [published, setPublished] = useState<PublicationResult | null>(null);

  const { data: season, error: seasonError } = useQuery(queries.applicationIntake(conf));
  const open = season?.applicationsOpen === true;
  const listed = season?.listed === true;

  const approved = applications.filter(a => a.status === "approved").length;
  const alreadyPublished = applications.some(a => a.status === "published");

  const publish = useMutation({
    mutationFn: () => publishTeams(conf),
    onSuccess: async (result: PublicationResult) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.applications }),
        qc.invalidateQueries({ queryKey: queryRoots.tournaments }),
        qc.invalidateQueries({ queryKey: queryRoots.teams }),
        qc.invalidateQueries({ queryKey: queryRoots.standings }),
      ]);
      setPublished(result);
      onSaved(`Published ${result.teams.length} team${result.teams.length === 1 ? "" : "s"}.`);
    },
  });

  const blocked =
    approved === 0
      ? alreadyPublished
        ? "Every approved team has been published."
        : "Nothing approved yet."
      : null;

  const publishRefusal = publish.isError ? refusalOf(publish.error) : null;
  const encodedConf = encodeURIComponent(conf);

  return (
    <div className="bg-bg3 border border-border rounded-lg p-4">
      {seasonError && (
        <ErrorLine message={`Couldn't read the season's state: ${errorMessage(seasonError)}`} />
      )}

      <SettingsRow
        label="Applications"
        hint={
          open
            ? "Any signed-in member can submit a team for this season right now, so this queue may still grow. Approved teams can be published as they come in."
            : listed
              ? "This season is public, so intake stays closed. Recruiting happens before publication, and the database enforces it."
              : "Closed. Nothing new arrives until intake is opened, so what is in the queue is the field unless it is reopened."
        }
      >
        <Badge variant={!open ? "muted" : "default"}>{open ? "Open" : "Closed"}</Badge>
      </SettingsRow>

      <SettingsRow
        label="Publish teams"
        hint="Creates a team entry for everything approved right now. Run it again as more are approved."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            type="button"
            disabled={publish.isPending || blocked !== null}
            onClick={() => publish.mutate()}
          >
            <Rocket size={14} aria-hidden="true" />
            {publish.isPending
              ? "Publishing…"
              : approved > 0
                ? `Publish approved teams (${approved})`
                : "Publish approved teams"}
          </Button>
          {blocked && <span className="text-text-dim text-xs">{blocked}</span>}
        </div>
      </SettingsRow>

      <SettingsRow
        label="Public visibility"
        hint={
          listed
            ? "Every visitor can see this season in the site's selectors, schedule and standings."
            : "Hidden from every visitor and every public read."
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={!listed ? "muted" : "default"}>{listed ? "Listed" : "Hidden"}</Badge>
          {season?.teamsPublishedAt && (
            <span className="text-text-dim text-xs">
              Teams first published {fmtDay(season.teamsPublishedAt)}
            </span>
          )}
        </div>
      </SettingsRow>

      {(alreadyPublished || (season?.teamsPublishedAt ?? null) !== null) && (
        <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-border pt-3 text-xs">
          <span className="text-text-dim">Next steps for published teams:</span>
          <Link
            to={`/league/${encodedConf}/admin/teams`}
            className="text-brand no-underline hover:underline"
          >
            Manage rosters in Teams
          </Link>
          <Link
            to={`/league/${encodedConf}/admin/discord`}
            className="text-brand no-underline hover:underline"
          >
            Provision team roles &amp; channels in Discord
          </Link>
        </div>
      )}

      {publishRefusal && (
        <div role="alert" className="mt-2">
          <p className="text-ccs-red text-sm">{publishRefusal.message}</p>
          {publishRefusal.issues.length > 0 && (
            <ul className="mt-1.5 list-disc pl-5 text-ccs-red text-xs">
              {formatRefusalIssues(publishRefusal.issues, applications, publishedTeams).map(issue => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {publish.isError && !publishRefusal && <ErrorLine message={errorMessage(publish.error)} />}

      {published && published.teams.length > 0 && (
        <div className="mt-3">
          <span className={LABEL_CLASS}>Published teams</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {published.teams.map(team => (
              <li key={team.id} className="text-sm">
                <TeamLink
                  teamId={team.id > 0 ? team.id : null}
                  className="text-brand no-underline hover:underline"
                >
                  {team.name} ({team.code})
                </TeamLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------- rows

interface CardProps {
  conf: string;
  application: TeamApplication;
  applications: readonly TeamApplication[];
  publishedTeams: readonly TeamRecord[];
  conflicts: QueueConflicts;
  defaultCollapsed: boolean;
  onSaved: (message: string) => void;
}

function ApplicationCard({
  conf,
  application,
  applications,
  publishedTeams,
  conflicts,
  defaultCollapsed,
  onSaved,
}: CardProps) {
  const qc = useQueryClient();
  const [message, setMessage] = useState("");
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  const review = useMutation({
    mutationFn: (decision: "approved" | "rejected") =>
      reviewApplication(
        conf,
        application.id,
        decision,
        message.trim() === "" ? null : message.trim(),
      ),
    onSuccess: async (_row, decision) => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      setMessage("");
      onSaved(
        decision === "rejected"
          ? `${application.teamName} sent back for changes. The submitter has been DMed.`
          : `${application.teamName} approved.`,
      );
    },
  });

  const reopen = useMutation({
    mutationFn: () => reopenApplication(conf, application.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved(`Returned ${application.teamName} to review.`);
    },
  });

  const publish = useMutation({
    mutationFn: () => publishApplication(conf, application.id),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.applications }),
        qc.invalidateQueries({ queryKey: queryRoots.tournaments }),
        qc.invalidateQueries({ queryKey: queryRoots.teams }),
        qc.invalidateQueries({ queryKey: queryRoots.standings }),
      ]);
      onSaved(`${application.teamName} is a team now.`);
    },
  });

  const refresh = useMutation({
    mutationFn: () => refreshApplicationAccounts(conf, application.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onSaved("Ranks updated.");
    },
  });

  const refusal = review.isError ? refusalOf(review.error) : null;
  const reopenRefusal = reopen.isError ? refusalOf(reopen.error) : null;
  const publishRefusal = publish.isError ? refusalOf(publish.error) : null;
  const submitter = application.submittedBy;
  const details = readApplicationDetails(application.applicationMetadata);
  const members = application.members ?? [];
  const acceptedPlaying = members.filter(m => m.status === "accepted" && isPlaying(m.roles));
  const acceptedStarters = acceptedPlaying.filter(m =>
    m.roles.some(r => (STARTER_ROLES as readonly string[]).includes(r.role)),
  ).length;
  const acceptedSubs = acceptedPlaying.filter(m =>
    m.roles.some(r => r.role === "sub"),
  ).length;
  const unverifiedPlaying = acceptedPlaying.filter(m => m.riot.verifiedAccounts === 0).length;
  const tagConflicts = conflicts.duplicateTags.get(application.id) ?? [];
  const playerConflictCount = members.filter(m =>
    conflicts.duplicatePlayers.has(`${application.id}:${m.profileId}`),
  ).length;
  const missingConfirmations =
    application.status === "submitted" && (!details.rulesAcknowledged || !details.ticketOpened);

  const trimmedMessage = message.trim();

  return (
    <div className="bg-bg2 border border-border rounded-lg overflow-hidden">
      <ApplicationTeamHeader team={application} />

      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-dim">
            <span>
              Submitted by{" "}
              <PlayerLink
                profileId={application.submittedByProfileId}
                className="text-brand hover:underline"
              >
                {submitter?.name ?? "Unnamed player"}
              </PlayerLink>
            </span>
            {application.submittedAt && <span>· {fmtKickoff(application.submittedAt)}</span>}
            <span>
              · {acceptedStarters}/5 starters
              {acceptedSubs > 0 ? `, ${acceptedSubs} sub${acceptedSubs === 1 ? "" : "s"}` : ""}
            </span>
            {unverifiedPlaying > 0 && (
              <span className="text-ccs-red">· {unverifiedPlaying} unverified</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {application.status === "published" &&
              application.publishedTeamId !== null &&
              application.publishedTeamId > 0 && (
                <Link
                  to={`/teams/${application.publishedTeamId}`}
                  className="inline-flex items-center gap-1 text-xs text-brand no-underline hover:underline"
                >
                  Team page
                  <ExternalLink size={12} aria-hidden="true" />
                </Link>
              )}
            <Button
              variant="quiet"
              size="inline"
              type="button"
              onClick={() => setCollapsed(c => !c)}
              aria-expanded={!collapsed}
            >
              {collapsed ? "Expand" : "Collapse"}
              <ChevronDown
                size={13}
                aria-hidden="true"
                className={`transition-transform duration-150 ${collapsed ? "" : "rotate-180"}`}
              />
            </Button>
          </div>
        </div>

        {!collapsed && (
          <>
            {(tagConflicts.length > 0 || playerConflictCount > 0 || missingConfirmations) && (
              <Alert className="mt-3 border-ccs-orange/40 bg-ccs-orange/10">
                <AlertTriangle size={15} className="text-ccs-orange" aria-hidden="true" />
                <AlertDescription className="flex flex-col gap-1 text-xs text-text-secondary">
                  {tagConflicts.length > 0 && (
                    <span>
                      Duplicate team tag <strong className="text-text-bright">{application.teamCode}</strong>{" "}
                      conflicts with {tagConflicts.join(", ")}.
                    </span>
                  )}
                  {playerConflictCount > 0 && (
                    <span>
                      {playerConflictCount}{" "}
                      {playerConflictCount === 1 ? "player is" : "players are"} also on another
                      active or published roster (flagged below).
                    </span>
                  )}
                  {missingConfirmations && (
                    <span>
                      Missing applicant confirmation:{" "}
                      {[
                        !details.rulesAcknowledged && "league rules",
                        !details.ticketOpened && "Discord ticket",
                      ]
                        .filter(Boolean)
                        .join(" and ")}
                      .
                    </span>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {application.applicantMessage && (
              <div className="mt-3 rounded-md border border-border bg-bg3 p-3">
                <span className={LABEL_CLASS}>Applicant&apos;s note</span>
                <p className="text-sm text-text-secondary whitespace-pre-wrap">
                  {application.applicantMessage}
                </p>
              </div>
            )}

            <ApplicationDetailsBlock details={details} />

            {(application.decisionMessage || application.reviewedAt) && (
              <div className="mt-3 rounded-md border border-border bg-bg3 p-3 text-sm text-text-secondary">
                <span className={LABEL_CLASS}>
                  {application.reviewedBy?.name
                    ? `Reviewed by ${application.reviewedBy.name}`
                    : "Staff review"}
                </span>
                {application.decisionMessage && (
                  <p className="whitespace-pre-wrap text-text">{application.decisionMessage}</p>
                )}
                {application.reviewedAt && (
                  <p className="mt-1 text-xs text-text-dim">{fmtKickoff(application.reviewedAt)}</p>
                )}
              </div>
            )}

            {application.members === undefined ? (
              <p className="mt-3 text-text-dim text-xs">
                This deployment isn&apos;t serving the roster with the queue. Approving here checks
                the structural rules the server already enforces, not the people.
              </p>
            ) : (
              <MemberList
                application={application}
                conflicts={conflicts}
                onRefresh={() => refresh.mutate()}
                refreshing={refresh.isPending}
                refreshError={refresh.isError ? errorMessage(refresh.error) : null}
              />
            )}

            {application.status === "approved" && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button
                  size="sm"
                  type="button"
                  disabled={publish.isPending || reopen.isPending}
                  onClick={() => publish.mutate()}
                >
                  <Rocket size={14} aria-hidden="true" />
                  {publish.isPending ? "Publishing…" : "Publish this team"}
                </Button>
                <ConfirmButton
                  title={`Return ${application.teamName} to review?`}
                  description="Moves this approved application back to Awaiting review so you can approve or request changes again. No Discord DM is sent."
                  confirmLabel="Return to review"
                  confirmVariant="default"
                  disabled={reopen.isPending || publish.isPending}
                  onConfirm={() => reopen.mutate()}
                  trigger={
                    <Button variant="outline" size="sm" type="button">
                      <RotateCcw size={14} aria-hidden="true" />
                      {reopen.isPending ? "Returning…" : "Return to review"}
                    </Button>
                  }
                />
                <span className="text-text-dim text-xs">
                  Publishing creates the team row. The season stays private.
                </span>
                {publishRefusal && (
                  <div role="alert" className="w-full">
                    <p className="text-ccs-red text-sm">{publishRefusal.message}</p>
                    {publishRefusal.issues.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-5 text-ccs-red text-xs">
                        {formatRefusalIssues(publishRefusal.issues, applications, publishedTeams).map(
                          issue => (
                            <li key={issue}>{issue}</li>
                          ),
                        )}
                      </ul>
                    )}
                  </div>
                )}
                {publish.isError && !publishRefusal && (
                  <ErrorLine message={errorMessage(publish.error)} />
                )}
                <ErrorLine
                  message={
                    reopenRefusal
                      ? reopenRefusal.message
                      : reopen.isError
                        ? errorMessage(reopen.error)
                        : null
                  }
                />
              </div>
            )}

            {application.status === "submitted" && (
              <div className="mt-4 border-t border-border pt-3">
                <Label className="mb-1" htmlFor={`decision-${application.id}`}>
                  Response to the applicant (shown on their card and in rejection DMs)
                </Label>
                <Textarea
                  id={`decision-${application.id}`}
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  maxLength={APPLICATION_MESSAGE_MAX}
                  rows={2}
                  placeholder="Optional on approval; explain what needs to change if sending back."
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    type="button"
                    disabled={review.isPending}
                    onClick={() => review.mutate("approved")}
                  >
                    <Check size={14} aria-hidden="true" />
                    Approve
                  </Button>
                  <ConfirmButton
                    title={`Send ${application.teamName} back for changes?`}
                    description={
                      trimmedMessage === ""
                        ? "You haven't written a response note yet. The captain will receive a Discord DM saying changes are needed with no explanation of what to fix."
                        : `The captain will receive a Discord DM with your feedback so they can edit and resubmit: "${trimmedMessage}"`
                    }
                    confirmLabel="Request changes"
                    confirmVariant="destructive"
                    disabled={review.isPending}
                    onConfirm={() => review.mutate("rejected")}
                    trigger={
                      <Button variant="outline" size="sm" type="button">
                        <X size={14} aria-hidden="true" />
                        Request changes
                      </Button>
                    }
                  />
                </div>
                <ErrorLine
                  message={
                    refusal ? refusal.message : review.isError ? errorMessage(review.error) : null
                  }
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function MemberList({
  application,
  conflicts,
  onRefresh,
  refreshing,
  refreshError,
}: {
  application: TeamApplication;
  conflicts: QueueConflicts;
  onRefresh: () => void;
  refreshing: boolean;
  refreshError: string | null;
}) {
  const [copyError, setCopyError] = useState<string | null>(null);
  const members = application.members ?? [];
  if (members.length === 0) return null;

  const checkedTimestamps = members
    .filter(m => m.status === "accepted" && isPlaying(m.roles) && m.riot.fetchedAt)
    .map(m => m.riot.fetchedAt!)
    .sort();
  const oldestCheck = checkedTimestamps[0] ?? null;

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`${LABEL_CLASS} mb-0`}>Roster</span>
          {application.links && <OpggLink links={application.links} team={application.teamName} />}
          {oldestCheck && (
            <span className="text-[11px] text-text-dim">
              Ranks checked {fmtKickoff(oldestCheck)}
            </span>
          )}
        </div>
        <Button variant="quiet" size="inline" type="button" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={13} aria-hidden="true" className={refreshing ? "animate-spin" : ""} />
          {refreshing ? "Checking…" : "Refresh ranks"}
        </Button>
      </div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {members.map(member => {
          const dupTeams = conflicts.duplicatePlayers.get(`${application.id}:${member.profileId}`) ?? [];
          return (
            <li key={member.id} className="flex flex-wrap items-center gap-2 text-sm">
              <PlayerAvatar src={member.avatar} />
              <InvitationStatusPill status={member.status} />
              <PlayerLink profileId={member.profileId} className="text-brand hover:underline">
                {memberLabel(member)}
              </PlayerLink>
              {member.handle && (
                <DiscordHandleCopy handle={member.handle} onError={setCopyError} />
              )}
              <span className="text-text-secondary text-xs">{roleSummary(member.roles)}</span>
              {isPlaying(member.roles) && <RankChip riot={member.riot} />}
              {isPlaying(member.roles) && member.riot.accounts.length > 0 && (
                <span className="font-mono text-[11px] text-text-dim">
                  {member.riot.accounts.join(", ")}
                </span>
              )}
              {dupTeams.length > 0 && (
                <Badge variant="muted" className="border-ccs-orange/40 text-ccs-orange">
                  Also on {dupTeams.join(", ")}
                </Badge>
              )}
              {member.dmStatus === "failed" && (
                <TooltipHint content="Discord DM failed; the invitation is still live in their website inbox.">
                  <span className="text-ccs-orange text-xs">DM failed</span>
                </TooltipHint>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorLine message={refreshError ?? copyError} />
    </>
  );
}
