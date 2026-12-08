/**
 * Team registration (`/register`). The applicant side of the team-application workflow.
 *
 * When the API serves `GET /tournaments/applications/open` publicly, signed-out visitors can
 * inspect open divisions, read intake notes, and open rulebooks before logging in with Discord.
 * On older API deployments that return 401 anonymously, signed-out visitors see a contextual
 * Discord sign-in prompt.
 */

import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Inbox, LogIn } from "lucide-react";
import { toast } from "sonner";
import { PageShell } from "../components/layout/PageShell";
import { RequireAuth } from "../components/auth/RequireAuth";
import { ApplicationCard } from "../components/apply/ApplicationCard";
import { ApplicationForm } from "../components/apply/ApplicationForm";
import { ApplicationStatusPill } from "../components/apply/applyUi";
import { ErrorLine } from "../components/admin/adminUi";
import { Markdown } from "../components/Markdown";
import { PillTabs } from "../components/PillTabs";
import { useInvitationSummary } from "../hooks/useInvitations";
import { useAuth } from "../lib/authContext";
import { queries } from "../lib/queries";
import { errorMessage, type ApplicationSeason } from "../lib/api";
import { DISCORD_INVITE } from "../lib/siteLinks";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Label } from "@/components/ui/label";

export default function Register() {
  const { isAuthenticated, loading } = useAuth();

  return (
    <PageShell maxWidth={880}>
      <h1 className="mb-1 font-display text-[30px] text-text-bright">
        Team registration
      </h1>
      <p className="mb-6 text-sm text-text-secondary">
        Start a team, invite your players, and send it to the league for review.
      </p>
      {loading ? (
        <div className="py-16 text-center text-text-subtle">Checking your session...</div>
      ) : isAuthenticated ? (
        <ApplyPanel />
      ) : (
        <AnonymousApplyView />
      )}
    </PageShell>
  );
}

/**
 * Signed-out view: previews open divisions and intake notes when the API serves them publicly,
 * falling back to `RequireAuth` on deployments where `/tournaments/applications/open` requires auth.
 */
function AnonymousApplyView() {
  const { login } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isPending, error } = useQuery(queries.publicOpenApplicationSeasons());

  if (isPending) {
    return <p className="text-text-dim">Checking which leagues are open…</p>;
  }

  // Older deployment returned 401 (`data === null`) or failed: prompt sign-in directly.
  if (error || data === null || data === undefined) {
    return (
      <RequireAuth
        signInTitle="Sign in to apply"
        signInBody="Log in with Discord to view open divisions, start a team application, or manage your roster."
      >
        {null}
      </RequireAuth>
    );
  }

  if (data.length === 0) {
    return <NoOpenLeaguesCard signedIn={false} />;
  }

  const paramConf = searchParams.get("conf");
  const conf = paramConf && data.some(s => s.conf === paramConf) ? paramConf : data[0].conf;
  const season = data.find(s => s.conf === conf) ?? data[0];

  const selectConf = (nextConf: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("conf", nextConf);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <DivisionSelector seasons={data} conf={conf} onSelect={selectConf} />

      <SeasonBriefing season={season} />

      <div className="rounded-lg border border-border bg-bg2 p-6">
        <h2 className="font-display text-[20px] text-text-bright">Ready to register?</h2>
        <p className="mt-2 text-sm text-text-secondary">
          Log in with Discord to start a team application for{" "}
          <span className="text-text-bright">{season.name}</span> or check invitations from another
          captain.
        </p>
        <div className="mt-4">
          <Button type="button" onClick={login}>
            <LogIn size={15} aria-hidden="true" />
            Log in with Discord
          </Button>
        </div>
      </div>
    </div>
  );
}

function ApplyPanel() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [formDirty, setFormDirty] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null);
  const { pendingCount } = useInvitationSummary();

  const { data: seasons, isPending, error } = useQuery(queries.openApplicationSeasons());
  const open = seasons ?? [];

  const paramConf = searchParams.get("conf");
  const conf = paramConf && open.some(s => s.conf === paramConf) ? paramConf : open[0]?.conf ?? "";
  const season = open.find(s => s.conf === conf) ?? null;

  const commitConf = (nextConf: string) => {
    setPendingSwitch(null);
    setFormDirty(false);
    const next = new URLSearchParams(searchParams);
    next.set("conf", nextConf);
    setSearchParams(next, { replace: true });
  };

  const requestConf = (nextConf: string) => {
    if (nextConf === conf) return;
    if (formDirty) {
      setPendingSwitch(nextConf);
      return;
    }
    commitConf(nextConf);
  };

  if (isPending) return <p className="text-text-dim">Checking which leagues are open…</p>;

  if (error) {
    return <ErrorLine message={`Couldn't check for open leagues: ${errorMessage(error)}`} />;
  }

  if (open.length === 0) {
    return <NoOpenLeaguesCard signedIn />;
  }

  const pendingSeason = pendingSwitch ? open.find(s => s.conf === pendingSwitch) : null;

  return (
    <div className="flex flex-col gap-6">
      {pendingCount > 0 && (
        <Alert className="border-brand/40 bg-brand/5">
          <Inbox size={15} className="text-brand" aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
            <span>
              You have {pendingCount} pending team{" "}
              {pendingCount === 1 ? "invitation" : "invitations"} waiting for your response.
            </span>
            <Link to="/team-invitations" className="font-heading text-xs text-brand no-underline hover:underline">
              Review invitations
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <DivisionSelector seasons={open} conf={conf} onSelect={requestConf} />

      {pendingSeason && (
        <Alert className="border-ccs-orange/40 bg-ccs-orange/10">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-text-secondary">
            <span>
              You have unsaved team details in this form. Switch to{" "}
              <strong className="text-text-bright">{pendingSeason.name}</strong> and discard them?
            </span>
            <div className="flex gap-2">
              <Button size="sm" type="button" onClick={() => commitConf(pendingSeason.conf)}>
                Switch anyway
              </Button>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setPendingSwitch(null)}
              >
                Stay here
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {season && <SeasonBriefing season={season} />}

      <ConfApplications
        key={conf}
        conf={conf}
        rulebookUrl={season?.rulebookUrl ?? null}
        myProfileId={profile?.id ?? null}
        onSaved={toast.success}
        onDirtyChange={setFormDirty}
      />

      <p className="flex items-center gap-2 text-sm text-text-dim">
        <Inbox size={15} aria-hidden="true" />
        Invited to somebody else&apos;s team?{" "}
        <Link to="/team-invitations" className="text-brand no-underline hover:underline">
          Check your invitations
        </Link>
      </p>
    </div>
  );
}

function DivisionSelector({
  seasons,
  conf,
  onSelect,
}: {
  seasons: readonly ApplicationSeason[];
  conf: string;
  onSelect: (conf: string) => void;
}) {
  if (seasons.length === 1) {
    return (
      <p className="text-sm text-text-secondary">
        Applying to <span className="text-text-bright">{seasons[0].name}</span>.
      </p>
    );
  }

  if (seasons.length <= 4) {
    return (
      <div>
        <span className="mb-2 block font-heading text-xs text-text-secondary">Applying to</span>
        <PillTabs
          label="Division to apply to"
          selected={conf}
          onSelect={onSelect}
          tabs={seasons.map(s => ({
            key: s.conf,
            label: s.codename ? `${s.codename} (${s.name})` : s.name,
          }))}
        />
      </div>
    );
  }

  return (
    <div className="max-w-sm">
      <Label className="mb-1" htmlFor="apply-conf">
        Applying to
      </Label>
      <NativeSelect
        id="apply-conf"
        value={conf}
        onChange={e => onSelect(e.target.value)}
      >
        {seasons.map(season => (
          <NativeSelectOption key={season.conf} value={season.conf}>
            {season.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

function SeasonBriefing({ season }: { season: ApplicationSeason }) {
  if (!season.applicationBody && !season.rulebookUrl) return null;

  return (
    <section className="rounded-lg border border-border bg-bg2 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-[20px] text-text-bright">League information</h2>
        {season.rulebookUrl && (
          <a
            href={season.rulebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-heading text-xs text-brand no-underline hover:underline"
          >
            <BookOpen size={14} aria-hidden="true" />
            Read the rulebook
          </a>
        )}
      </div>
      {season.applicationBody && (
        <div className="mt-2">
          <Markdown body={season.applicationBody} />
        </div>
      )}
    </section>
  );
}

function NoOpenLeaguesCard({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-bg2 p-6">
      <h2 className="font-display text-[20px] text-text-bright">
        No leagues are taking teams right now.
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-text-secondary">
        Registration opens before each season. Join the Discord to hear about it first, and if
        somebody has already invited you to their team, the invitation is waiting in your inbox.
      </p>
      <div className="mt-5 flex flex-wrap gap-4 text-sm">
        {DISCORD_INVITE && (
          <a
            href={DISCORD_INVITE}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand no-underline hover:text-text-bright"
          >
            Open Discord
          </a>
        )}
        <Link to="/team-invitations" className="text-brand no-underline hover:text-text-bright">
          Your team invitations
        </Link>
        {signedIn && (
          <Link to="/my-applications" className="text-brand no-underline hover:text-text-bright">
            My applications
          </Link>
        )}
      </div>
    </div>
  );
}

interface ConfProps {
  conf: string;
  rulebookUrl: string | null;
  myProfileId: number | null;
  onSaved: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}

function ConfApplications({ conf, rulebookUrl, myProfileId, onSaved, onDirtyChange }: ConfProps) {
  const [starting, setStarting] = useState(false);

  const { data, isPending, error } = useQuery({
    ...queries.myApplications(conf, myProfileId),
    staleTime: 0,
  });
  const applications = data ?? [];

  if (isPending) return <p className="text-text-dim">Loading your applications…</p>;
  if (error) {
    return <ErrorLine message={`Couldn't load your applications: ${errorMessage(error)}`} />;
  }

  const live = applications.filter(a => a.submittedByProfileId === myProfileId);
  const asMember = applications.filter(a => a.submittedByProfileId !== myProfileId);

  return (
    <div className="flex flex-col gap-5">
      {live.length === 0 && !starting && (
        <div className="rounded-lg border border-border bg-bg2 p-5">
          <h2 className="font-display text-[20px] text-text-bright">Start a team</h2>
          <p className="mt-2 text-sm text-text-secondary">
            Nothing goes to the league until you submit it. After saving your team details, add
            yourself and invite your teammates.
          </p>
          <div className="mt-4">
            <ApplicationForm
              conf={conf}
              onDirtyChange={onDirtyChange}
              onDone={message => {
                setStarting(false);
                onSaved(message);
              }}
            />
          </div>
        </div>
      )}

      {live.map(application => (
        <ApplicationCard
          key={application.id}
          application={application}
          myProfileId={myProfileId}
          applicationsOpen
          listed={false}
          rulebookUrl={rulebookUrl}
          onSaved={onSaved}
        />
      ))}

      {asMember.length > 0 && (
        <section>
          <h2 className="font-heading text-sm text-text-bright">Teams you&apos;re on</h2>
          <ul className="mt-2 flex flex-col">
            {asMember.map(application => (
              <li
                key={application.id}
                className="flex flex-wrap items-center gap-2.5 border-b border-border py-2.5 last:border-b-0"
              >
                <span className="font-heading text-sm text-text-bright">
                  {application.teamName}
                </span>
                <span className="font-mono text-xs text-text-secondary">
                  {application.teamCode}
                </span>
                <ApplicationStatusPill status={application.status} />
                <span className="text-xs text-text-dim">
                  run by {application.submittedBy?.name ?? "another player"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live.length > 0 && !starting && (
        <button
          type="button"
          onClick={() => setStarting(true)}
          className="self-start bg-transparent border-none p-0 cursor-pointer font-heading text-xs text-text-dim hover:text-text-bright"
        >
          Start another team
        </button>
      )}

      {starting && live.length > 0 && (
        <div className="rounded-lg border border-border bg-bg2 p-5">
          <h2 className="font-display text-[20px] text-text-bright">Another team</h2>
          <p className="mt-2 text-sm text-text-secondary">
            One person can run more than one team, though you can only play for one of them.
          </p>
          <div className="mt-4">
            <ApplicationForm
              conf={conf}
              onDirtyChange={onDirtyChange}
              onDone={message => {
                setStarting(false);
                onSaved(message);
              }}
              onCancel={() => setStarting(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
