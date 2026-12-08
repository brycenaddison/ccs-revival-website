import { useQueries, useQuery } from "@tanstack/react-query";
import { useAuth } from "../lib/authContext";
import { queries } from "../lib/queries";

/**
 * Whether the signed-in member has any application they submitted.
 *
 * Uses `GET /tournaments/applications/mine` when the API supports it (so submitted, approved, and
 * rejected applications stay reachable after intake closes). Falls back to per-conference reads
 * across open application seasons when the cross-conference route is not deployed (404 -> null).
 */
export function useHasLiveApplication(): boolean {
  const { isAuthenticated, profile } = useAuth();
  const myProfileId = profile?.id ?? null;

  const allQuery = useQuery({
    ...queries.myAllApplications(myProfileId),
    enabled: isAuthenticated && myProfileId !== null,
  });

  const needsFallback = isAuthenticated && allQuery.isFetched && allQuery.data === null;

  const { data: seasons } = useQuery({
    ...queries.openApplicationSeasons(),
    enabled: needsFallback,
  });

  const confs = needsFallback && seasons ? seasons.map(s => s.conf) : [];

  const fallbackHasAny = useQueries({
    queries: confs.map(conf => queries.myApplications(conf, myProfileId)),
    combine: results =>
      myProfileId !== null &&
      results.some(r => (r.data ?? []).some(a => a.submittedByProfileId === myProfileId)),
  });

  if (!isAuthenticated || myProfileId === null) return false;
  if (allQuery.data) {
    return allQuery.data.seasons.some(season => season.applications.length > 0);
  }
  return fallbackHasAny;
}
