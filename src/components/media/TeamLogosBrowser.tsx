import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Search, Shield } from "lucide-react";
import { toast } from "sonner";
import { errorMessage, type TeamLogoEntry, type TeamLogoSeason } from "@/lib/api";
import { queries } from "@/lib/queries";
import { CHECKERBOARD_STYLE, formatMarkdownImage } from "@/lib/media/format";
import { useDebounced } from "@/hooks/useDebounced";
import { TeamLink } from "../league/TeamLink";
import { CopyAction } from "../CopyAction";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { FilterField } from "../stats/FilterBar";
import { cn } from "@/lib/cn";

export interface SelectedTeamLogo {
  url: string;
  alt: string;
  suggestedWidth: number;
}

interface Props {
  /** Picker mode selects a logo; browse mode offers copy actions and team links. */
  mode?: "browse" | "pick";
  /** Keeps the filter bar pinned while team cards scroll inside the remaining viewport. */
  fillViewport?: boolean;
  selectedUrl?: string | null;
  onSelect?: (picked: SelectedTeamLogo) => void;
}

function ColorSwatchCopy({ hex, label }: { hex: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    if (!navigator.clipboard) {
      toast.error("Couldn't reach the clipboard.");
      return;
    }
    void navigator.clipboard.writeText(hex).then(
      () => {
        setCopied(true);
        toast.success(`Copied ${label} color ${hex}.`);
        window.setTimeout(() => setCopied(false), 1400);
      },
      () => toast.error("Couldn't reach the clipboard."),
    );
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${label} color ${hex}`}
      className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-bg3 px-1.5 py-0.5 font-mono text-[10px] text-text transition-colors hover:bg-bg-input hover:text-text-bright"
    >
      <span
        className="size-2 shrink-0 rounded-full border border-border2"
        style={{ backgroundColor: hex }}
        aria-hidden="true"
      />
      <span>{hex}</span>
      {copied ? (
        <Check size={9} aria-hidden="true" className="text-ccs-green" />
      ) : (
        <Copy size={9} aria-hidden="true" className="text-text-dim" />
      )}
    </button>
  );
}

export function TeamLogosBrowser({
  mode = "browse",
  fillViewport = false,
  selectedUrl = null,
  onSelect,
}: Props) {
  const [search, setSearch] = useState("");
  const [seasonScope, setSeasonScope] = useState<"current" | "all" | string>("current");
  const [includeMissing, setIncludeMissing] = useState(false);
  const q = useDebounced(search.trim());

  const queryParams = useMemo(
    () => ({
      ...(seasonScope !== "current" && seasonScope !== "all" ? { conf: seasonScope } : {}),
      ...(q !== "" ? { q } : {}),
      ...(mode === "browse" && includeMissing ? { includeMissing: true } : {}),
    }),
    [seasonScope, q, mode, includeMissing],
  );

  // Load all visible seasons once so the season dropdown stays populated even when narrowed to one conf.
  const allMeta = useQuery(queries.mediaTeamLogos({}));
  const list = useQuery(queries.mediaTeamLogos(queryParams));

  const seasons = allMeta.data?.seasons ?? list.data?.seasons ?? [];
  const teams = list.data?.teams ?? [];

  const visibleSeasons = useMemo<TeamLogoSeason[]>(() => {
    const source = list.data?.seasons ?? seasons;
    if (seasonScope === "current") {
      const active = source.filter(s => s.active);
      return active.length > 0 ? active : source;
    }
    if (seasonScope === "all") return source;
    return source.filter(s => s.conf === seasonScope);
  }, [list.data?.seasons, seasons, seasonScope]);

  const grouped = useMemo(() => {
    const byConf = new Map<string, TeamLogoEntry[]>();
    for (const team of teams) {
      if (mode === "pick" && !team.logo) continue;
      const bucket = byConf.get(team.conf) ?? [];
      bucket.push(team);
      byConf.set(team.conf, bucket);
    }
    return visibleSeasons
      .map(season => ({ season, teams: byConf.get(season.conf) ?? [] }))
      .filter(group => group.teams.length > 0);
  }, [teams, visibleSeasons, mode]);

  const compact = mode === "pick";

  const results = (
    <div className={cn(fillViewport ? "p-3.5" : "")}>
      {list.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't load team logos</AlertTitle>
          <AlertDescription>{errorMessage(list.error)}</AlertDescription>
        </Alert>
      ) : list.isPending ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-secondary">
          <Spinner />
          <span>Loading team logos...</span>
        </div>
      ) : grouped.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Shield />
            </EmptyMedia>
            <EmptyTitle>No team logos found</EmptyTitle>
            <EmptyDescription>
              Try switching the season filter to All seasons or clearing your search.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-5">
          {grouped.map(({ season, teams: seasonTeams }) => (
            <section key={season.conf} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm text-text-bright">{season.name}</h2>
                <span className="font-mono text-xs text-text-dim">{season.conf}</span>
                {season.active && <Badge variant="outline">Active</Badge>}
                {!season.listed && <Badge>Hidden</Badge>}
              </div>

              <div
                className={cn(
                  "grid gap-2",
                  compact
                    ? "grid-cols-[repeat(auto-fill,minmax(195px,1fr))]"
                    : "grid-cols-[repeat(auto-fill,minmax(235px,1fr))]",
                )}
              >
                {seasonTeams.map(team => {
                  const selected = compact && selectedUrl !== null && team.logo === selectedUrl;
                  if (compact) {
                    return (
                      <button
                        key={team.id}
                        type="button"
                        disabled={!team.logo}
                        onClick={() => {
                          if (!team.logo || !onSelect) return;
                          onSelect({ url: team.logo, alt: team.name, suggestedWidth: 128 });
                        }}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-lg border bg-bg2 p-2 text-left transition-colors hover:border-brand/60",
                          selected ? "border-brand ring-1 ring-brand" : "border-border",
                        )}
                      >
                        <div
                          style={CHECKERBOARD_STYLE}
                          className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border border-border p-1"
                        >
                          {team.logo ? (
                            <img
                              src={team.logo}
                              alt={team.name}
                              loading="lazy"
                              decoding="async"
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <span className="text-[10px] text-text-dim">None</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-heading text-xs text-text-bright">
                            {team.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <Badge variant="muted" className="font-mono">
                              {team.code}
                            </Badge>
                            {!season.listed && <Badge>Hidden</Badge>}
                          </div>
                        </div>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={team.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-bg2 p-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          style={CHECKERBOARD_STYLE}
                          className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded border border-border p-1"
                        >
                          {team.logo ? (
                            <img
                              src={team.logo}
                              alt={team.name}
                              loading="lazy"
                              decoding="async"
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <span className="text-[10px] text-text-dim">None</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <TeamLink
                            teamId={team.id}
                            className="inline-flex max-w-full items-center gap-1 font-heading text-xs text-text-bright no-underline hover:text-brand"
                          >
                            <span className="truncate">{team.name}</span>
                            <ExternalLink size={10} aria-hidden="true" className="shrink-0 text-text-dim" />
                          </TeamLink>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <Badge variant="muted" className="font-mono">
                              {team.code}
                            </Badge>
                            {season.codename && (
                              <span className="text-[11px] text-text-dim">{season.codename}</span>
                            )}
                          </div>
                          {(team.color || team.colorSecondary) && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {team.color && <ColorSwatchCopy hex={team.color} label="primary" />}
                              {team.colorSecondary && (
                                <ColorSwatchCopy hex={team.colorSecondary} label="secondary" />
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5">
                        {team.logo ? (
                          <>
                            <CopyAction
                              text={team.logo}
                              title={`Copy ${team.name} logo URL`}
                              label="Copy URL"
                              message={`Copied ${team.name} logo URL.`}
                              onReport={msg => toast.success(msg)}
                              onError={msg => toast.error(msg)}
                            />
                            <CopyAction
                              text={formatMarkdownImage(team.logo, team.name, 128)}
                              title={`Copy ${team.name} Markdown`}
                              label="Copy MD"
                              message={`Copied ${team.name} Markdown.`}
                              onReport={msg => toast.success(msg)}
                              onError={msg => toast.error(msg)}
                            />
                          </>
                        ) : (
                          <span className="text-[11px] text-text-dim">No logo uploaded</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className={cn("flex flex-col gap-3", fillViewport && "min-h-0 flex-1")}>
      <div className="flex shrink-0 flex-wrap items-end gap-3 rounded-lg border border-border bg-bg2 p-3">
        <div className="min-w-[180px] flex-1">
          <FilterField label="Search team">
            <div className="relative">
              <Search
                size={14}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
              />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Team name or code..."
                className="pl-8"
              />
            </div>
          </FilterField>
        </div>

        <div className="min-w-[200px]">
          <FilterField label="Season">
            <NativeSelect value={seasonScope} onChange={e => setSeasonScope(e.target.value)}>
              <NativeSelectOption value="current">Current seasons</NativeSelectOption>
              <NativeSelectOption value="all">All seasons</NativeSelectOption>
              {seasons.map(s => (
                <NativeSelectOption key={s.conf} value={s.conf}>
                  {s.name} ({s.conf}){!s.listed ? " (Hidden)" : ""}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FilterField>
        </div>

        {mode === "browse" && (
          <label className="flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-text-secondary">
            <Checkbox
              checked={includeMissing}
              onCheckedChange={v => setIncludeMissing(v === true)}
            />
            <span>Include teams without logos</span>
          </label>
        )}
      </div>

      {fillViewport ? (
        <ScrollArea className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-bg2/35 [&_[data-slot=scroll-area-viewport]>div]:block!">
          {results}
        </ScrollArea>
      ) : (
        results
      )}
    </div>
  );
}
