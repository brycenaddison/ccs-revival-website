import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import {
  championArtVariants,
  loadCatalogChampions,
  loadCatalogItems,
  loadCatalogRunes,
  loadCatalogSpells,
  loadChampionKit,
  POSITION_ASSETS,
  RANK_CREST_ASSETS,
  type CatalogChampionAbility,
  type CatalogItem,
  type CatalogRuneGroup,
  type CatalogSpell,
  type ChampionInfo,
} from "@/lib/media/cdragonCatalog";
import { CHECKERBOARD_STYLE, formatMarkdownImage } from "@/lib/media/format";
import { CopyAction } from "../CopyAction";
import { PillGroup } from "../stats/FilterBar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";

type SubCategory = "champions" | "items" | "runes" | "spells" | "static";

const SUB_CATEGORY_OPTIONS: readonly { value: SubCategory; label: string }[] = [
  { value: "champions", label: "Champions" },
  { value: "items", label: "Items" },
  { value: "runes", label: "Runes" },
  { value: "spells", label: "Spells" },
  { value: "static", label: "Lanes & Ranks" },
];

export interface SelectedGameAsset {
  url: string;
  alt: string;
  suggestedWidth: number | null;
}

interface Props {
  mode?: "browse" | "pick";
  /** Keeps the sub-category and search bar pinned while results scroll inside the viewport. */
  fillViewport?: boolean;
  selectedUrl?: string | null;
  onSelect?: (picked: SelectedGameAsset) => void;
}

function AssetCopyBar({ url, alt, width }: { url: string; alt: string; width: number | null }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5">
      <CopyAction
        text={url}
        title={`Copy ${alt} URL`}
        label="Copy URL"
        message={`Copied ${alt} URL.`}
        onReport={m => toast.success(m)}
        onError={m => toast.error(m)}
      />
      <CopyAction
        text={formatMarkdownImage(url, alt, width)}
        title={`Copy ${alt} Markdown`}
        label="Copy MD"
        message={`Copied ${alt} Markdown.`}
        onReport={m => toast.success(m)}
        onError={m => toast.error(m)}
      />
    </div>
  );
}

export function GameAssetsBrowser({
  mode = "browse",
  fillViewport = false,
  selectedUrl = null,
  onSelect,
}: Props) {
  const [sub, setSub] = useState<SubCategory>("champions");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);

  const [champions, setChampions] = useState<readonly ChampionInfo[] | null>(null);
  const [items, setItems] = useState<readonly CatalogItem[] | null>(null);
  const [runes, setRunes] = useState<readonly CatalogRuneGroup[] | null>(null);
  const [spells, setSpells] = useState<readonly CatalogSpell[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedChampId, setSelectedChampId] = useState<number | null>(null);
  const [kit, setKit] = useState<readonly CatalogChampionAbility[] | null>(null);
  const [kitLoading, setKitLoading] = useState(false);

  const q = search.trim().toLowerCase();
  const compact = mode === "pick";

  // Load each manifest lazily when its sub-tab is opened.
  useEffect(() => {
    let active = true;
    setLoadError(null);
    if (sub === "champions" && champions === null) {
      loadCatalogChampions()
        .then(list => {
          if (!active) return;
          setChampions(list);
          if (list.length > 0) setSelectedChampId(prev => prev ?? list[0].key);
        })
        .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : String(e)); });
    } else if (sub === "items" && items === null) {
      loadCatalogItems()
        .then(list => { if (active) setItems(list); })
        .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : String(e)); });
    } else if (sub === "runes" && runes === null) {
      loadCatalogRunes()
        .then(list => { if (active) setRunes(list); })
        .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : String(e)); });
    } else if (sub === "spells" && spells === null) {
      loadCatalogSpells()
        .then(list => { if (active) setSpells(list); })
        .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : String(e)); });
    }
    return () => { active = false; };
  }, [sub, champions, items, runes, spells]);

  // Lazy load Passive + Q/W/E/R for the selected champion.
  useEffect(() => {
    if (sub !== "champions" || selectedChampId === null) return;
    let active = true;
    setKitLoading(true);
    setKit(null);
    loadChampionKit(selectedChampId)
      .then(entries => {
        if (!active) return;
        setKit(entries);
        setKitLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setKit(null);
        setKitLoading(false);
      });
    return () => { active = false; };
  }, [sub, selectedChampId]);

  const filteredChampions = useMemo(() => {
    if (!champions) return [];
    if (!q) return champions;
    return champions.filter(
      c => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
    );
  }, [champions, q]);

  const activeChamp = useMemo(() => {
    if (!champions || champions.length === 0) return null;
    return champions.find(c => c.key === selectedChampId) ?? filteredChampions[0] ?? champions[0];
  }, [champions, selectedChampId, filteredChampions]);

  const filteredItems = useMemo(() => {
    if (!items) return [];
    return items.filter(it => {
      if (!showAll && !it.standardSr) return false;
      if (q && !it.name.toLowerCase().includes(q) && !String(it.id).includes(q)) return false;
      return true;
    });
  }, [items, showAll, q]);

  const filteredSpells = useMemo(() => {
    if (!spells) return [];
    return spells.filter(sp => {
      if (!showAll && !sp.standardSr) return false;
      if (q && !sp.name.toLowerCase().includes(q) && !String(sp.id).includes(q)) return false;
      return true;
    });
  }, [spells, showAll, q]);

  const filteredRunes = useMemo(() => {
    if (!runes) return [];
    if (!q) return runes;
    return runes
      .map(group => ({
        ...group,
        entries: group.entries.filter(
          e => e.name.toLowerCase().includes(q) || group.name.toLowerCase().includes(q),
        ),
      }))
      .filter(group => group.entries.length > 0);
  }, [runes, q]);

  const loading =
    (sub === "champions" && champions === null) ||
    (sub === "items" && items === null) ||
    (sub === "runes" && runes === null) ||
    (sub === "spells" && spells === null);

  const visibleItems = showAll ? filteredItems.slice(0, 400) : filteredItems;

  const championListGrid = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(82px,1fr))] gap-1.5 p-3">
      {filteredChampions.map(champ => {
        const isCurrent = activeChamp?.key === champ.key;
        return (
          <button
            key={champ.key}
            type="button"
            onClick={() => setSelectedChampId(champ.key)}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1 rounded-md border bg-bg2 p-1.5 text-center transition-colors hover:border-brand/60",
              isCurrent ? "border-brand bg-bg-input" : "border-border",
            )}
          >
            <img
              src={champ.icon}
              alt={champ.name}
              loading="lazy"
              decoding="async"
              className="size-11 rounded object-cover"
            />
            <span className="w-full truncate font-heading text-[11px] text-text-bright">
              {champ.name}
            </span>
          </button>
        );
      })}
    </div>
  );

  const championDetailPanel = activeChamp && (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <img
            src={activeChamp.icon}
            alt={activeChamp.name}
            className="size-9 rounded object-cover"
          />
          <div>
            <h3 className="font-display text-base text-text-bright">{activeChamp.name}</h3>
            <p className="font-mono text-[11px] text-text-dim">Champion #{activeChamp.key}</p>
          </div>
        </div>
        <Badge variant="muted">Community Dragon CDN</Badge>
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2.5">
        {championArtVariants(activeChamp.key).map(variant => {
          const picked = compact && selectedUrl === variant.url;
          if (compact) {
            return (
              <button
                key={variant.key}
                type="button"
                onClick={() =>
                  onSelect?.({
                    url: variant.url,
                    alt: activeChamp.name,
                    suggestedWidth: variant.suggestedWidth,
                  })
                }
                className={cn(
                  "cursor-pointer space-y-1.5 rounded-md border bg-bg3 p-2 text-left transition-colors hover:border-brand/60",
                  picked ? "border-brand ring-1 ring-brand" : "border-border",
                )}
              >
                <div
                  style={CHECKERBOARD_STYLE}
                  className="flex h-20 items-center justify-center overflow-hidden rounded"
                >
                  <img
                    src={variant.url}
                    alt={`${activeChamp.name} ${variant.label}`}
                    loading="lazy"
                    decoding="async"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-heading text-text-bright">{variant.label}</span>
                  <span className="font-mono text-[10px] text-text-dim">
                    {variant.suggestedWidth ? `${variant.suggestedWidth} px` : "Auto"}
                  </span>
                </div>
              </button>
            );
          }

          return (
            <div
              key={variant.key}
              className="space-y-2 rounded-md border border-border bg-bg3 p-2"
            >
              <div
                style={CHECKERBOARD_STYLE}
                className="flex h-24 items-center justify-center overflow-hidden rounded"
              >
                <img
                  src={variant.url}
                  alt={`${activeChamp.name} ${variant.label}`}
                  loading="lazy"
                  decoding="async"
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="font-heading text-xs text-text-bright">{variant.label}</div>
              <AssetCopyBar
                url={variant.url}
                alt={activeChamp.name}
                width={variant.suggestedWidth}
              />
            </div>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <div className="font-heading text-xs text-text-secondary">Abilities</div>
        {kitLoading ? (
          <div className="flex items-center gap-2 py-2 text-xs text-text-dim">
            <Spinner />
            <span>Loading abilities...</span>
          </div>
        ) : kit && kit.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
            {kit.map(ab => {
              const alt = `${activeChamp.name} ${ab.name}`;
              const picked = compact && selectedUrl === ab.url;
              if (compact) {
                return (
                  <button
                    key={ab.key}
                    type="button"
                    onClick={() => onSelect?.({ url: ab.url, alt, suggestedWidth: 28 })}
                    className={cn(
                      "flex cursor-pointer flex-col items-center gap-1.5 rounded-md border bg-bg3 p-2 text-center transition-colors hover:border-brand/60",
                      picked ? "border-brand ring-1 ring-brand" : "border-border",
                    )}
                  >
                    <div className="relative">
                      <img
                        src={ab.url}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        className="size-9 rounded object-cover"
                      />
                      <span className="absolute right-0 bottom-0 rounded-tl bg-bg/85 px-1 font-mono text-[10px] font-bold text-text-bright">
                        {ab.key}
                      </span>
                    </div>
                    <span className="w-full truncate text-[11px] text-text-bright">{ab.name}</span>
                  </button>
                );
              }

              return (
                <div
                  key={ab.key}
                  className="flex flex-col justify-between gap-2 rounded-md border border-border bg-bg3 p-2"
                >
                  <div className="flex items-center gap-2">
                    <div className="relative shrink-0">
                      <img
                        src={ab.url}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        className="size-9 rounded object-cover"
                      />
                      <span className="absolute right-0 bottom-0 rounded-tl bg-bg/85 px-1 font-mono text-[10px] font-bold text-text-bright">
                        {ab.key}
                      </span>
                    </div>
                    <span className="min-w-0 flex-1 truncate text-xs text-text-bright">
                      {ab.name}
                    </span>
                  </div>
                  <AssetCopyBar url={ab.url} alt={alt} width={28} />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-text-dim">Abilities unavailable for this champion.</p>
        )}
      </div>
    </div>
  );

  const nonChampionContent = (
    <div className={cn(fillViewport ? "p-3.5" : "")}>
      {sub === "items" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-2">
            {visibleItems.map(item => {
              const picked = compact && selectedUrl === item.url;
              if (compact) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect?.({ url: item.url, alt: item.name, suggestedWidth: 28 })}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border bg-bg2 p-2 text-left transition-colors hover:border-brand/60",
                      picked ? "border-brand ring-1 ring-brand" : "border-border",
                    )}
                  >
                    <img
                      src={item.url}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className="size-8 shrink-0 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-heading text-xs text-text-bright">{item.name}</div>
                      <div className="font-mono text-[10px] text-text-dim">#{item.id}</div>
                    </div>
                  </button>
                );
              }

              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-bg2 p-2"
                >
                  <div className="flex items-center gap-2">
                    <img
                      src={item.url}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className="size-9 shrink-0 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-heading text-xs text-text-bright">{item.name}</div>
                      <div className="font-mono text-[10px] text-text-dim">#{item.id}</div>
                    </div>
                  </div>
                  <AssetCopyBar url={item.url} alt={item.name} width={28} />
                </div>
              );
            })}
          </div>
          {showAll && filteredItems.length > visibleItems.length && (
            <p className="text-center text-xs text-text-dim">
              Showing {visibleItems.length} of {filteredItems.length} items. Narrow your search to
              find specific variants.
            </p>
          )}
        </div>
      ) : sub === "runes" ? (
        <div className="space-y-3.5">
          {filteredRunes.map(group => (
            <section
              key={group.id}
              className="space-y-2 rounded-lg border border-border bg-bg2 p-3"
            >
              <div className="flex items-center gap-2">
                {group.icon && (
                  <img
                    src={group.icon}
                    alt=""
                    aria-hidden="true"
                    className="size-5 object-contain"
                  />
                )}
                <h3 className="font-display text-sm text-text-bright">{group.name}</h3>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">
                {group.entries.map(entry => {
                  const picked = compact && selectedUrl === entry.url;
                  if (compact) {
                    return (
                      <button
                        key={`${entry.kind}-${entry.id}`}
                        type="button"
                        onClick={() =>
                          onSelect?.({ url: entry.url, alt: entry.name, suggestedWidth: 28 })
                        }
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-md border bg-bg3 p-2 text-left transition-colors hover:border-brand/60",
                          picked ? "border-brand ring-1 ring-brand" : "border-border",
                        )}
                      >
                        <img
                          src={entry.url}
                          alt={entry.name}
                          loading="lazy"
                          decoding="async"
                          className="size-8 shrink-0 object-contain"
                        />
                        <span className="min-w-0 flex-1 truncate text-xs text-text-bright">
                          {entry.name}
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`${entry.kind}-${entry.id}`}
                      className="flex flex-col justify-between gap-2 rounded-md border border-border bg-bg3 p-2"
                    >
                      <div className="flex items-center gap-2">
                        <img
                          src={entry.url}
                          alt={entry.name}
                          loading="lazy"
                          decoding="async"
                          className="size-8 shrink-0 object-contain"
                        />
                        <span className="min-w-0 flex-1 truncate font-heading text-xs text-text-bright">
                          {entry.name}
                        </span>
                      </div>
                      <AssetCopyBar url={entry.url} alt={entry.name} width={28} />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : sub === "spells" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
          {filteredSpells.map(spell => {
            const picked = compact && selectedUrl === spell.url;
            if (compact) {
              return (
                <button
                  key={spell.id}
                  type="button"
                  onClick={() =>
                    onSelect?.({ url: spell.url, alt: spell.name, suggestedWidth: 28 })
                  }
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg border bg-bg2 p-2 text-left transition-colors hover:border-brand/60",
                    picked ? "border-brand ring-1 ring-brand" : "border-border",
                  )}
                >
                  <img
                    src={spell.url}
                    alt={spell.name}
                    loading="lazy"
                    decoding="async"
                    className="size-8 shrink-0 rounded object-cover"
                  />
                  <span className="truncate font-heading text-xs text-text-bright">
                    {spell.name}
                  </span>
                </button>
              );
            }

            return (
              <div
                key={spell.id}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-bg2 p-2"
              >
                <div className="flex items-center gap-2">
                  <img
                    src={spell.url}
                    alt={spell.name}
                    loading="lazy"
                    decoding="async"
                    className="size-9 shrink-0 rounded object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate font-heading text-xs text-text-bright">
                    {spell.name}
                  </span>
                </div>
                <AssetCopyBar url={spell.url} alt={spell.name} width={28} />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="space-y-2 rounded-lg border border-border bg-bg2 p-3">
            <h3 className="font-display text-sm text-text-bright">Positions</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {POSITION_ASSETS.filter(p => !q || p.name.toLowerCase().includes(q)).map(pos => {
                const picked = compact && selectedUrl === pos.url;
                if (compact) {
                  return (
                    <button
                      key={pos.key}
                      type="button"
                      onClick={() => onSelect?.({ url: pos.url, alt: pos.name, suggestedWidth: 28 })}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-md border bg-bg3 p-2.5 text-left transition-colors hover:border-brand/60",
                        picked ? "border-brand ring-1 ring-brand" : "border-border",
                      )}
                    >
                      <img src={pos.url} alt={pos.name} className="size-7 shrink-0 object-contain" />
                      <span className="font-heading text-xs text-text-bright">{pos.name}</span>
                    </button>
                  );
                }

                return (
                  <div
                    key={pos.key}
                    className="flex flex-col justify-between gap-2 rounded-md border border-border bg-bg3 p-2"
                  >
                    <div className="flex items-center gap-2">
                      <img src={pos.url} alt={pos.name} className="size-7 shrink-0 object-contain" />
                      <span className="font-heading text-xs text-text-bright">{pos.name}</span>
                    </div>
                    <AssetCopyBar url={pos.url} alt={pos.name} width={28} />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-2 rounded-lg border border-border bg-bg2 p-3">
            <h3 className="font-display text-sm text-text-bright">Ranked Mini Crests</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {RANK_CREST_ASSETS.filter(r => !q || r.name.toLowerCase().includes(q)).map(rank => {
                const picked = compact && selectedUrl === rank.url;
                if (compact) {
                  return (
                    <button
                      key={rank.key}
                      type="button"
                      onClick={() =>
                        onSelect?.({ url: rank.url, alt: rank.name, suggestedWidth: 28 })
                      }
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-md border bg-bg3 p-2 text-left transition-colors hover:border-brand/60",
                        picked ? "border-brand ring-1 ring-brand" : "border-border",
                      )}
                    >
                      <img src={rank.url} alt={rank.name} className="size-8 shrink-0 object-contain" />
                      <span className="font-heading text-xs text-text-bright">{rank.name}</span>
                    </button>
                  );
                }

                return (
                  <div
                    key={rank.key}
                    className="flex flex-col justify-between gap-2 rounded-md border border-border bg-bg3 p-2"
                  >
                    <div className="flex items-center gap-2">
                      <img src={rank.url} alt={rank.name} className="size-8 shrink-0 object-contain" />
                      <span className="font-heading text-xs text-text-bright">{rank.name}</span>
                    </div>
                    <AssetCopyBar url={rank.url} alt={rank.name} width={28} />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );

  return (
    <div className={cn("flex flex-col gap-3", fillViewport && "min-h-0 flex-1")}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-bg2 p-3">
        <PillGroup
          options={SUB_CATEGORY_OPTIONS}
          isActive={v => sub === v}
          onSelect={v => {
            setSub(v as SubCategory);
            setSearch("");
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          {(sub === "items" || sub === "spells") && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
              <Checkbox checked={showAll} onCheckedChange={v => setShowAll(v === true)} />
              <span>Show all</span>
            </label>
          )}
          <div className="relative w-52 max-w-full">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
            />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={`Search ${sub === "static" ? "lanes or ranks" : sub}...`}
              className="pl-8"
            />
          </div>
        </div>
      </div>

      {loadError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't load Community Dragon manifest</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-secondary">
          <Spinner />
          <span>Loading Community Dragon catalog...</span>
        </div>
      ) : sub === "champions" ? (
        <div
          className={cn(
            "grid grid-cols-1 gap-3 lg:grid-cols-12",
            fillViewport && "min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1.4fr)] lg:grid-rows-1",
          )}
        >
          {fillViewport ? (
            <ScrollArea className="min-h-0 h-full overflow-hidden rounded-lg border border-border bg-bg2/35 lg:col-span-5 [&_[data-slot=scroll-area-viewport]>div]:block!">
              {championListGrid}
            </ScrollArea>
          ) : (
            <ScrollArea className="max-h-[460px] overflow-hidden rounded-lg border border-border bg-bg2/35 lg:col-span-5 [&>[data-slot=scroll-area-viewport]]:max-h-[inherit] [&_[data-slot=scroll-area-viewport]>div]:block!">
              {championListGrid}
            </ScrollArea>
          )}

          {activeChamp &&
            (fillViewport ? (
              <ScrollArea className="min-h-0 h-full overflow-hidden rounded-lg border border-border bg-bg2 lg:col-span-7 [&_[data-slot=scroll-area-viewport]>div]:block!">
                {championDetailPanel}
              </ScrollArea>
            ) : (
              <div className="rounded-lg border border-border bg-bg2 lg:col-span-7">
                {championDetailPanel}
              </div>
            ))}
        </div>
      ) : fillViewport ? (
        <ScrollArea className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-bg2/35 [&_[data-slot=scroll-area-viewport]>div]:block!">
          {nonChampionContent}
        </ScrollArea>
      ) : (
        nonChampionContent
      )}
    </div>
  );
}
