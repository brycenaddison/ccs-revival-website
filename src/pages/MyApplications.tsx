/**
 * My applications (`/my-applications`). Every team the signed-in member has submitted, grouped by
 * league.
 *
 * Reads `GET /tournaments/applications/mine` first so captains keep visibility of submitted,
 * approved, rejected, and published applications even after intake closes. Falls back cleanly to
 * per-conference reads over `GET /tournaments/applications/open` on older API deployments (404).
 */

import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronDown, PlusCircle } from "lucide-react";
import { toast } from "sonner";
import { PageShell } from "../components/layout/PageShell";
import { RequireAuth } from "../components/auth/RequireAuth";
import { ApplicationCard } from "../components/apply/ApplicationCard";
import { ErrorLine } from "../components/admin/adminUi";
import { Markdown } from "../components/Markdown";
import { useAuth } from "../lib/authContext";
import { queries } from "../lib/queries";
import {
  errorMessage,
  type ApplicationSeason,
  type MyApplicationSeason,
  type TeamApplication,
} from "../lib/api";
import { Badge } from "@/components/ui/badge";

export default function MyApplications() {
  return (
    <PageShell maxWidth={880}>
      <h1 className="mb-1 font-display text-[30px] text-text-bright">My applications</h1>
      <p className="mb-6 text-sm text-text-secondary">
        Every team you&apos;ve started or submitted, league by league.
      </p>
      <RequireAuth
        signInTitle="Sign in to view your applications"
        signInBody="Log in with Discord to check the status of your team applications and manage your rosters."
      >
        <Panel />
      </RequireAuth>
    </PageShell>
  );
}

function Panel() {
  const { profile } = useAuth();
  const myProfileId = profile?.id ?? null;

  const allQuery = useQuery({
    ...queries.myAllApplications(myProfileId),
    staleTime: 0,
  });

  // Fall back to open-season fan-out only when `/tournaments/applications/mine` is unavailable (404 -> null).
  const useFallback = allQuery.isFetched && allQuery.data === null;

  const seasonsQuery = useQuery({
    ...queries.openApplicationSeasons(),
    enabled: useFallback,
  });
  const openSeasons = seasonsQuery.data ?? [];

  const fallbackResults = useQueries({
    queries: useFallback
      ? openSeasons.map(season => ({
          ...queries.myApplications(season.conf, myProfileId),
          staleTime: 0,
        }))
      : [],
  });

  // Still check open seasons for the empty-state "Start a team" link when `/applications/mine` returned empty.
  const openCheck = useQuery({
    ...queries.openApplicationSeasons(),
    enabled: !useFallback && (allQuery.data?.seasons.length ?? 0) === 0,
  });

  if (allQuery.isPending) {
    return <p className="text-text-dim">Loading your applications…</p>;
  }

  if (allQuery.error) {
    return (
      <ErrorLine message={`Couldn't load your applications: ${errorMessage(allQuery.error)}`} />
    );
  }

  if (useFallback) {
    if (seasonsQuery.isPending) {
      return <p className="text-text-dim">Checking which leagues are open…</p>;
    }
    if (seasonsQuery.error) {
      return (
        <ErrorLine message={`Couldn't check for open leagues: ${errorMessage(seasonsQuery.error)}`} />
      );
    }
    if (fallbackResults.some(r => r.isPending)) {
      return <p className="text-text-dim">Loading your applications…</p>;
    }
  }

  const sections: Array<{
    season: ApplicationSeason & { applicationsOpen: boolean; listed: boolean };
    error: unknown;
    applications: TeamApplication[];
  }> = allQuery.data
    ? allQuery.data.seasons.map((s: MyApplicationSeason) => ({
        season: s,
        error: null,
        applications: s.applications.filter(a => a.submittedByProfileId === myProfileId),
      }))
    : openSeasons.map((season, i) => ({
        season: { ...season, applicationsOpen: true, listed: false },
        error: fallbackResults[i]?.error ?? null,
        applications: (fallbackResults[i]?.data ?? []).filter(
          a => a.submittedByProfileId === myProfileId,
        ),
      }));

  const shown = sections.filter(s => s.applications.length > 0 || s.error !== null);
  const anyOpenLeague = useFallback
    ? openSeasons.length > 0
    : (openCheck.data?.length ?? 0) > 0 || sections.some(s => s.season.applicationsOpen);

  if (shown.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg2 p-6">
        <h2 className="font-display text-[20px] text-text-bright">Nothing submitted</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          {!anyOpenLeague
            ? "You don't have any team applications on record, and no leagues are taking teams right now."
            : "You haven't started a team in any league that's taking applications."}
        </p>
        <div className="mt-5 flex flex-wrap gap-4 text-sm">
          {anyOpenLeague && (
            <Link to="/register" className="text-brand no-underline hover:text-text-bright">
              Start a team
            </Link>
          )}
          <Link to="/team-invitations" className="text-brand no-underline hover:text-text-bright">
            Your team invitations
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {shown.map(({ season, error, applications }) => (
        <LeagueSection
          key={season.conf}
          season={season}
          error={error}
          applications={applications}
          myProfileId={myProfileId}
          onSaved={toast.success}
        />
      ))}

      {anyOpenLeague && (
        <p className="flex items-center gap-2 text-sm text-text-dim">
          <PlusCircle size={15} aria-hidden="true" />
          Want to enter another team?{" "}
          <Link to="/register" className="text-brand no-underline hover:underline">
            Go to team registration
          </Link>
        </p>
      )}
    </div>
  );
}

function LeagueSection({
  season,
  error,
  applications,
  myProfileId,
  onSaved,
}: {
  season: ApplicationSeason & { applicationsOpen: boolean; listed: boolean };
  error: unknown;
  applications: readonly TeamApplication[];
  myProfileId: number | null;
  onSaved: (message: string) => void;
}) {
  const sub = [season.codename, season.shortname].filter((s): s is string => s !== null);

  return (
    <section>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="font-display text-[22px] text-text-bright">{season.name}</h2>
        {!season.applicationsOpen && <Badge variant="muted">Intake closed</Badge>}
      </div>
      {sub.length > 0 && <p className="text-xs text-text-dim">{sub.join(" · ")}</p>}

      <div className="mt-3">
        <LeagueInfoDisclosure season={season} />
      </div>

      {error !== null && (
        <ErrorLine message={`Couldn't load your applications: ${errorMessage(error)}`} />
      )}

      <div className="mt-4 flex flex-col gap-5">
        {applications.map(application => (
          <ApplicationCard
            key={application.id}
            application={application}
            myProfileId={myProfileId}
            applicationsOpen={season.applicationsOpen}
            listed={season.listed}
            rulebookUrl={season.rulebookUrl}
            onSaved={onSaved}
          />
        ))}
      </div>
    </section>
  );
}

function LeagueInfoDisclosure({ season }: { season: ApplicationSeason }) {
  const empty = season.applicationBody === null && season.rulebookUrl === null;

  return (
    <details className="group rounded-lg border border-border bg-bg2">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-heading text-sm text-text-bright [&::-webkit-details-marker]:hidden">
        <ChevronDown
          size={15}
          aria-hidden="true"
          className="shrink-0 transition-transform duration-150 group-open:rotate-180"
        />
        League application info
      </summary>
      <div className="border-t border-border px-4 py-4">
        {season.rulebookUrl && (
          <p className="flex items-center gap-2 text-sm">
            <BookOpen size={15} aria-hidden="true" className="shrink-0 text-text-secondary" />
            <a
              href={season.rulebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand no-underline hover:text-text-bright"
            >
              Read the rulebook
            </a>
          </p>
        )}
        {season.applicationBody && (
          <div className={season.rulebookUrl ? "mt-3" : ""}>
            <Markdown body={season.applicationBody} />
          </div>
        )}
        {empty && (
          <p className="text-sm text-text-dim">
            This league hasn&apos;t written any application notes.
          </p>
        )}
      </div>
    </details>
  );
}
