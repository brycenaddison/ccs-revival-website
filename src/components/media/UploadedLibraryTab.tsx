import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderCog, ImageOff, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  errorMessage,
  MEDIA_IMAGE_WARN_BYTES,
  MEDIA_PAGE_LIMIT_DEFAULT,
  type MediaAsset,
  type MediaAssetsQuery,
  type MediaKind,
  type MediaSort,
} from "@/lib/api";
import { queries } from "@/lib/queries";
import { useAdminAccess } from "@/lib/adminAccess";
import { useCursorPage } from "@/hooks/useCursorPage";
import { useDebounced } from "@/hooks/useDebounced";
import { formatBytes, formatDurationMs, formatMarkdownImage } from "@/lib/media/format";
import { MediaAssetPreview } from "./MediaAssetPreview";
import { AssetDetailDialog } from "./AssetDetailDialog";
import { CategoriesDialog } from "./CategoriesDialog";
import { UploadAssetsDialog } from "./UploadAssetsDialog";
import { CopyAction } from "../CopyAction";
import { CursorPager } from "../CursorPager";
import { FilterField, PillGroup } from "../stats/FilterBar";
import { ViewToggle } from "../stats/ViewToggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/cn";

type ViewMode = "grid" | "table";
type KindFilter = "all" | MediaKind;

const VIEW_OPTIONS: readonly { value: ViewMode; label: string }[] = [
  { value: "grid", label: "Grid" },
  { value: "table", label: "Table" },
];

const KIND_OPTIONS: readonly { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "image", label: "Images" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
];

interface Props {
  /** Keeps the filter/search bar pinned while the asset grid or table scrolls inside the viewport. */
  fillViewport?: boolean;
}

export function UploadedLibraryTab({ fillViewport = false }: Props) {
  const { isSiteAdmin } = useAdminAccess();
  const pages = useCursorPage();

  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [category, setCategory] = useState<string>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [conf, setConf] = useState<string>("all");
  const [tag, setTag] = useState<string>("");
  const [sort, setSort] = useState<MediaSort>("newest");
  const [view, setView] = useState<ViewMode>("grid");
  const [includeArchived, setIncludeArchived] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<MediaAsset | null>(null);

  // Cursors are bound to `sort` and filter shape; reset paging on any change.
  useEffect(() => {
    pages.reset();
  }, [q, category, kind, conf, tag, sort, includeArchived, pages.reset]);

  const filters = useMemo<MediaAssetsQuery>(
    () => ({
      ...(q !== "" ? { q } : {}),
      ...(category !== "all" ? { category } : {}),
      ...(kind !== "all" ? { kind } : {}),
      ...(conf !== "all" ? { conf } : {}),
      ...(tag !== "" ? { tag } : {}),
      ...(includeArchived ? { includeArchived: true } : {}),
      sort,
      cursor: pages.cursor,
      limit: MEDIA_PAGE_LIMIT_DEFAULT,
    }),
    [q, category, kind, conf, tag, includeArchived, sort, pages.cursor],
  );

  const list = useQuery(queries.mediaAssets(filters));
  const logosMeta = useQuery(queries.mediaTeamLogos({}));

  const categories = list.data?.categories ?? [];
  const items = list.data?.items ?? [];
  const activeTags = list.data?.tags ?? [];
  const configured = list.data?.configured ?? true;
  const limits = list.data?.limits;
  const seasons = logosMeta.data?.seasons ?? [];

  const categoryById = useMemo(
    () => new Map(categories.map(c => [c.id, c])),
    [categories],
  );

  const categoryOptions = useMemo(
    () => [
      { value: "all", label: "All" },
      ...categories.map(c => ({ value: String(c.id), label: `${c.name} (${c.assetCount})` })),
      { value: "uncategorized", label: "Uncategorized" },
    ],
    [categories],
  );

  const results = (
    <div className={cn(fillViewport ? "p-3.5" : "")}>
      {list.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't load media assets</AlertTitle>
          <AlertDescription>{errorMessage(list.error)}</AlertDescription>
        </Alert>
      ) : list.isPending ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-secondary">
          <Spinner />
          <span>Loading media assets...</span>
        </div>
      ) : items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ImageOff />
            </EmptyMedia>
            <EmptyTitle>No media assets match those filters</EmptyTitle>
            <EmptyDescription>
              Try clearing a filter, including archived assets, or uploading new files.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : view === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
          {items.map(asset => {
            const cat = asset.categoryId !== null ? categoryById.get(asset.categoryId) : null;
            const oversized =
              asset.mediaKind === "image" && asset.byteSize > MEDIA_IMAGE_WARN_BYTES;
            const dur = formatDurationMs(asset.durationMs);
            const dimOrDur =
              asset.width && asset.height ? `${asset.width}x${asset.height}` : (dur ?? "");

            return (
              <div
                key={asset.id}
                className="flex flex-col overflow-hidden rounded-lg border border-border bg-bg2 transition-colors hover:border-brand/50"
              >
                <button
                  type="button"
                  onClick={() => setSelectedAsset(asset)}
                  className="relative block h-32 w-full cursor-pointer border-b border-border p-0 text-left"
                >
                  <MediaAssetPreview asset={asset} className="h-full w-full" />
                  <div className="pointer-events-none absolute top-1.5 left-1.5 flex flex-wrap gap-1">
                    <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white uppercase">
                      {asset.mediaKind}
                    </span>
                    {asset.archivedAt && (
                      <span className="rounded bg-ccs-orange/90 px-1.5 py-0.5 font-heading text-[10px] text-black">
                        Archived
                      </span>
                    )}
                    {asset.conf && (
                      <span className="rounded bg-ccs-purple/90 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        {asset.conf}
                      </span>
                    )}
                  </div>
                  <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex flex-wrap justify-end gap-1">
                    {oversized && (
                      <span className="rounded bg-ccs-gold px-1.5 py-0.5 font-heading text-[10px] font-semibold text-black">
                        &gt; 5 MiB
                      </span>
                    )}
                    <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                      {dimOrDur ? `${dimOrDur} · ` : ""}
                      {formatBytes(asset.byteSize)}
                    </span>
                  </div>
                </button>

                <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedAsset(asset)}
                      className="block w-full cursor-pointer truncate text-left font-heading text-xs text-text-bright hover:text-brand"
                    >
                      {asset.title}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Badge variant="muted">{cat ? cat.name : "Uncategorized"}</Badge>
                      {asset.tags.slice(0, 2).map(t => (
                        <span
                          key={t}
                          className="rounded bg-bg3 px-1.5 py-0.5 text-[10px] text-text-secondary"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5">
                    <CopyAction
                      text={asset.url}
                      title={`Copy ${asset.title} URL`}
                      label="Copy URL"
                      message={`Copied ${asset.title} URL.`}
                      onReport={m => toast.success(m)}
                      onError={m => toast.error(m)}
                    />
                    {asset.mediaKind === "image" ? (
                      <CopyAction
                        text={formatMarkdownImage(asset.url, asset.title, null)}
                        title={`Copy ${asset.title} Markdown`}
                        label="Copy MD"
                        message={`Copied ${asset.title} Markdown.`}
                        onReport={m => toast.success(m)}
                        onError={m => toast.error(m)}
                      />
                    ) : (
                      <Button
                        type="button"
                        variant="quiet"
                        size="inline"
                        onClick={() => setSelectedAsset(asset)}
                      >
                        Details
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Table containerClassName="rounded-lg border border-border bg-bg2">
          <TableHeader>
            <TableRow>
              <TableHead className="w-full">Asset</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Details</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(asset => {
              const cat = asset.categoryId !== null ? categoryById.get(asset.categoryId) : null;
              const oversized =
                asset.mediaKind === "image" && asset.byteSize > MEDIA_IMAGE_WARN_BYTES;
              const dur = formatDurationMs(asset.durationMs);
              return (
                <TableRow key={asset.id}>
                  <TableCell className="max-w-0">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setSelectedAsset(asset)}
                        className="h-9 w-14 shrink-0 cursor-pointer overflow-hidden rounded border border-border p-0"
                      >
                        <MediaAssetPreview asset={asset} className="h-full w-full" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setSelectedAsset(asset)}
                          className="block max-w-full cursor-pointer truncate text-left font-heading text-sm text-text-bright hover:text-brand"
                        >
                          {asset.title}
                        </button>
                        <div className="truncate font-mono text-[11px] text-text-dim">
                          {asset.originalFilename}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant="muted">{cat ? cat.name : "Uncategorized"}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">
                    {asset.mediaKind}
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span>
                        {asset.width && asset.height
                          ? `${asset.width}x${asset.height} · `
                          : dur
                            ? `${dur} · `
                            : ""}
                        {formatBytes(asset.byteSize)}
                      </span>
                      {oversized && (
                        <Badge variant="outline" className="border-ccs-gold/60 text-ccs-gold">
                          &gt; 5 MiB
                        </Badge>
                      )}
                      {asset.archivedAt && <Badge>Archived</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3">
                      <CopyAction
                        text={asset.url}
                        title={`Copy ${asset.title} URL`}
                        label="Copy URL"
                        message={`Copied ${asset.title} URL.`}
                        onReport={m => toast.success(m)}
                        onError={m => toast.error(m)}
                      />
                      {asset.mediaKind === "image" && (
                        <CopyAction
                          text={formatMarkdownImage(asset.url, asset.title, null)}
                          title={`Copy ${asset.title} Markdown`}
                          label="Copy MD"
                          message={`Copied ${asset.title} Markdown.`}
                          onReport={m => toast.success(m)}
                          onError={m => toast.error(m)}
                        />
                      )}
                      <Button
                        type="button"
                        variant="quiet"
                        size="inline"
                        onClick={() => setSelectedAsset(asset)}
                      >
                        Inspect
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <CursorPager pages={pages} nextCursor={list.data?.nextCursor ?? null} />
    </div>
  );

  return (
    <div className={cn("flex flex-col gap-3", fillViewport && "min-h-0 flex-1")}>
      <div className="shrink-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-text-secondary">
            First-party broadcast graphics, crew photos, overlays, audio cues, and editorial banners.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCategoriesOpen(true)}
            >
              <FolderCog size={14} aria-hidden="true" />
              Manage categories
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!configured}
              onClick={() => setUploadOpen(true)}
            >
              <Upload size={14} aria-hidden="true" />
              Upload assets
            </Button>
          </div>
        </div>

        {list.data && !configured && (
          <Alert variant="warning">
            <AlertTitle>Media library storage is not configured</AlertTitle>
            <AlertDescription>
              Uploads are disabled until media library storage is configured on the server. Existing
              catalog metadata remains browsable.
            </AlertDescription>
          </Alert>
        )}

        {/* Filter bar */}
        <div className="space-y-2.5 rounded-lg border border-border bg-bg2 p-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <FilterField label="Search">
                <div className="relative">
                  <Search
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
                  />
                  <Input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Title, description, filename, or tag..."
                    className="pl-8"
                  />
                </div>
              </FilterField>
            </div>

            <FilterField label="Season">
              <NativeSelect value={conf} onChange={e => setConf(e.target.value)}>
                <NativeSelectOption value="all">All seasons</NativeSelectOption>
                <NativeSelectOption value="none">No season (global)</NativeSelectOption>
                {seasons.map(s => (
                  <NativeSelectOption key={s.conf} value={s.conf}>
                    {s.name} ({s.conf}){!s.listed ? " (Hidden)" : ""}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </FilterField>

            <FilterField label="Sort">
              <NativeSelect value={sort} onChange={e => setSort(e.target.value as MediaSort)}>
                <NativeSelectOption value="newest">Newest first</NativeSelectOption>
                <NativeSelectOption value="oldest">Oldest first</NativeSelectOption>
                <NativeSelectOption value="name">Name (A to Z)</NativeSelectOption>
                <NativeSelectOption value="size">Largest file</NativeSelectOption>
              </NativeSelect>
            </FilterField>

            <div className="flex flex-wrap items-end justify-between gap-2">
              <ViewToggle options={VIEW_OPTIONS} value={view} onChange={setView} />
              <label className="flex cursor-pointer items-center gap-2 pb-1 text-xs text-text-secondary">
                <Switch
                  size="sm"
                  checked={includeArchived}
                  onCheckedChange={checked => setIncludeArchived(checked)}
                />
                <span>Archived</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-2.5">
            <FilterField label="Category" group>
              <PillGroup
                options={categoryOptions}
                isActive={v => category === v}
                onSelect={v => setCategory(v)}
              />
            </FilterField>

            <FilterField label="Type" group>
              <PillGroup
                options={KIND_OPTIONS}
                isActive={v => kind === v}
                onSelect={v => setKind(v as KindFilter)}
              />
            </FilterField>
          </div>

          {activeTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
              <span className="mr-1 font-heading text-[10px] text-text-secondary">Tag</span>
              {tag !== "" && (
                <button
                  type="button"
                  onClick={() => setTag("")}
                  className="cursor-pointer rounded-full border border-brand/60 bg-brand-light px-2 py-0.5 text-[11px] text-text-bright"
                >
                  #{tag} ×
                </button>
              )}
              {activeTags
                .filter(t => t !== tag)
                .slice(0, 18)
                .map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTag(t)}
                    className="cursor-pointer rounded-full border border-border px-2 py-0.5 text-[11px] text-text-secondary transition-colors hover:bg-bg-input hover:text-text-bright"
                  >
                    #{t}
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {fillViewport ? (
        <ScrollArea className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-bg2/35 [&_[data-slot=scroll-area-viewport]>div]:block!">
          {results}
        </ScrollArea>
      ) : (
        results
      )}

      <UploadAssetsDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        categories={categories}
        seasons={seasons}
        suggestedTags={activeTags}
        limits={limits}
        onUseExisting={existing => setSelectedAsset(existing)}
      />

      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />

      <AssetDetailDialog
        asset={selectedAsset}
        categories={categories}
        seasons={seasons}
        isSiteAdmin={isSiteAdmin}
        onClose={() => setSelectedAsset(null)}
        onUpdated={updated => setSelectedAsset(updated)}
        onDeleted={() => setSelectedAsset(null)}
      />
    </div>
  );
}
