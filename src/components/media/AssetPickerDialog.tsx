/**
 * Shared image picker modal for `MarkdownEditor` and `ImageUpload`.
 *
 * Strictly filtered to insertable images (`kind=image` on `/media/assets`): video and audio files
 * never appear here because Markdown `<img>` tags and single-image fields cannot render them.
 *
 * Tab visibility follows the role authorization matrix:
 *  - Upload / URL: always available (defaults to uncataloged `POST /uploads/images`; opt-in
 *    "Also save to Media Library" checkbox is unchecked by default and visible only to media staff).
 *  - Media Library: visible to site `admin`, `production`, and `content`.
 *  - Team Logos: visible to media staff and anyone holding at least one league grant.
 *  - Game Assets: always available (public Community Dragon CDN).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ImageOff, Loader2, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  errorMessage,
  MEDIA_IMAGE_ACCEPT,
  MEDIA_TITLE_MAX,
  mediaDuplicateConflict,
  UPLOAD_ACCEPT,
  UPLOAD_MAX_BYTES,
  uploadImage,
  uploadMediaAsset,
  UploadRejected,
  type MediaAsset,
} from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { queries, queryRoots } from "@/lib/queries";
import { useCursorPage } from "@/hooks/useCursorPage";
import { useDebounced } from "@/hooks/useDebounced";
import {
  CHECKERBOARD_STYLE,
  formatBytes,
  formatMarkdownImage,
  parseTagInput,
  titleFromFilename,
} from "@/lib/media/format";
import { hasMediaStaffRole } from "./mediaAccess";
import { TeamLogosBrowser } from "./TeamLogosBrowser";
import { GameAssetsBrowser } from "./GameAssetsBrowser";
import { UnderlineTabs, type UnderlineTab } from "../UnderlineTabs";
import { CursorPager } from "../CursorPager";
import { PillGroup } from "../stats/FilterBar";
import { ErrorLine } from "../admin/adminUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/cn";

export type AssetPickerTab = "upload" | "library" | "team-logos" | "game-assets";

export interface PickedImageAsset {
  url: string;
  alt: string;
  width?: number | null;
}

export interface AssetPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (picked: PickedImageAsset) => void;
  mode?: "markdown" | "url";
  defaultTab?: AssetPickerTab;
  title?: string;
  initialAlt?: string;
}

const WIDTH_PRESETS: readonly { value: number | null; label: string }[] = [
  { value: null, label: "Auto (full)" },
  { value: 28, label: "28 px" },
  { value: 48, label: "48 px" },
  { value: 128, label: "128 px" },
  { value: 320, label: "320 px" },
];

const QUICK_EDITORIAL_TAGS = ["header", "footer", "banner"] as const;

export default function AssetPickerDialog({
  open,
  onOpenChange,
  onSelect,
  mode = "markdown",
  defaultTab,
  title,
  initialAlt = "",
}: AssetPickerDialogProps) {
  const qc = useQueryClient();
  const { hasRole, leagues } = useAuth();
  const canUseLibrary = hasMediaStaffRole(hasRole);
  const canUseTeamLogos = canUseLibrary || leagues.length > 0;

  const availableTabs = useMemo<UnderlineTab<AssetPickerTab>[]>(() => {
    const list: UnderlineTab<AssetPickerTab>[] = [{ key: "upload", label: "Upload / URL" }];
    if (canUseLibrary) list.push({ key: "library", label: "Media Library" });
    if (canUseTeamLogos) list.push({ key: "team-logos", label: "Team Logos" });
    list.push({ key: "game-assets", label: "Game Assets" });
    return list;
  }, [canUseLibrary, canUseTeamLogos]);

  const resolveInitialTab = (): AssetPickerTab => {
    const requested = defaultTab ?? (canUseLibrary ? "library" : "upload");
    return availableTabs.some(t => t.key === requested) ? requested : "upload";
  };

  const [tab, setTab] = useState<AssetPickerTab>(resolveInitialTab);
  const [selectedUrl, setSelectedUrl] = useState<string>("");
  const [altText, setAltText] = useState<string>(initialAlt);
  const [width, setWidth] = useState<number | null>(null);
  const [customWidth, setCustomWidth] = useState<string>("");

  // Upload / URL tab state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadCategoryId, setUploadCategoryId] = useState("");
  const [uploadTagsText, setUploadTagsText] = useState("");
  const [uploadConf, setUploadConf] = useState("");
  const [pasteUrl, setPasteUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [duplicateFile, setDuplicateFile] = useState<File | null>(null);
  const [duplicateExisting, setDuplicateExisting] = useState<MediaAsset | null>(null);
  const [dragging, setDragging] = useState(false);

  // Media Library tab state (strictly kind=image)
  const libPages = useCursorPage();
  const [libSearch, setLibSearch] = useState("");
  const libQ = useDebounced(libSearch.trim());
  const [libCategory, setLibCategory] = useState<string>("all");

  useEffect(() => {
    if (!open) return;
    setTab(resolveInitialTab());
    setSelectedUrl("");
    setAltText(initialAlt);
    setWidth(null);
    setCustomWidth("");
    setSaveToLibrary(false);
    setUploadTitle("");
    setUploadTagsText("");
    setUploadConf("");
    setPasteUrl("");
    setUploadError(null);
    setDuplicateFile(null);
    setDuplicateExisting(null);
    setUploadProgress(0);
  }, [open, defaultTab, initialAlt]);

  useEffect(() => {
    libPages.reset();
  }, [libQ, libCategory, libPages.reset]);

  const libraryQuery = useQuery({
    ...queries.mediaAssets({
      kind: "image",
      ...(libQ !== "" ? { q: libQ } : {}),
      ...(libCategory !== "all" ? { category: libCategory } : {}),
      cursor: libPages.cursor,
      limit: 24,
    }),
    enabled: open && canUseLibrary && (tab === "library" || saveToLibrary),
  });

  const seasonsQuery = useQuery({
    ...queries.mediaTeamLogos({}),
    enabled: open && canUseLibrary && saveToLibrary,
  });

  const categories = libraryQuery.data?.categories ?? [];
  const libraryConfigured = libraryQuery.data?.configured ?? true;

  // Default opt-in library uploads to "Editorial" when that category exists.
  useEffect(() => {
    if (!saveToLibrary || uploadCategoryId !== "" || categories.length === 0) return;
    const editorial = categories.find(c => c.slug === "editorial");
    if (editorial) setUploadCategoryId(String(editorial.id));
  }, [saveToLibrary, uploadCategoryId, categories]);

  const applyPick = (url: string, alt: string, suggestedWidth: number | null = null) => {
    setSelectedUrl(url);
    setAltText(alt);
    setWidth(suggestedWidth);
    setCustomWidth(suggestedWidth !== null ? String(suggestedWidth) : "");
  };

  const handleFileUpload = async (file: File | undefined, allowDuplicate = false) => {
    if (!file || uploading) return;
    setUploadError(null);
    setDuplicateFile(null);
    setDuplicateExisting(null);
    setUploading(true);
    setUploadProgress(0);

    const effectiveTitle = uploadTitle.trim() || titleFromFilename(file.name);
    if (!uploadTitle.trim()) setUploadTitle(effectiveTitle);

    try {
      if (saveToLibrary && canUseLibrary && libraryConfigured) {
        const created = await uploadMediaAsset(
          {
            file,
            title: effectiveTitle,
            categoryId: uploadCategoryId === "" ? null : Number(uploadCategoryId),
            tags: parseTagInput(uploadTagsText),
            conf: uploadConf || null,
            allowDuplicate,
          },
          {
            onProgress: fraction => setUploadProgress(Math.round(fraction * 100)),
          },
        );
        await Promise.all([
          qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
          qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
        ]);
        applyPick(created.url, created.title, null);
        toast.success(`Saved "${created.title}" to the Media Library.`);
      } else {
        const url = await uploadImage(file);
        applyPick(url, effectiveTitle, null);
        toast.success("Uploaded image.");
      }
    } catch (err) {
      const dup = mediaDuplicateConflict(err);
      if (dup) {
        setDuplicateFile(file);
        setDuplicateExisting(dup.existing);
        setUploadError(dup.error);
      } else if (err instanceof UploadRejected) {
        setUploadError(err.message);
      } else {
        setUploadError(errorMessage(err));
      }
    } finally {
      setUploading(false);
    }
  };

  const categoryOptions = useMemo(
    () => [
      { value: "all", label: "All" },
      ...categories.map(c => ({ value: String(c.id), label: c.name })),
      { value: "uncategorized", label: "Uncategorized" },
    ],
    [categories],
  );

  const parsedCustomWidth = (() => {
    const trimmed = customWidth.trim();
    if (trimmed === "") return null;
    const n = Number.parseInt(trimmed, 10);
    return Number.isInteger(n) && n >= 1 && n <= 9999 ? n : null;
  })();

  const effectiveWidth = customWidth.trim() !== "" ? parsedCustomWidth : width;

  const confirm = () => {
    if (!selectedUrl.trim()) return;
    onSelect({
      url: selectedUrl.trim(),
      alt: altText.trim(),
      width: mode === "markdown" ? effectiveWidth : null,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!uploading) onOpenChange(next); }}>
      <DialogContent
        showCloseButton={!uploading}
        className="top-1/2 left-1/2 flex max-h-[90dvh] w-[calc(100vw-24px)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border p-0"
      >
        <DialogHeader className="shrink-0 border-b border-border px-5 py-3.5 pr-12">
          <DialogTitle className="font-display text-lg text-text-bright">
            {title ?? (mode === "markdown" ? "Insert image" : "Choose an image")}
          </DialogTitle>
          <DialogDescription>
            Upload a file, paste a link, or choose from cataloged images, team logos, and game
            assets.
          </DialogDescription>
        </DialogHeader>

        <div className="shrink-0 px-5 pt-2">
          <UnderlineTabs tabs={availableTabs} selected={tab} onSelect={setTab} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          {tab === "upload" && (
            <div className="mx-auto max-w-2xl space-y-4">
              {/* Native picker stays directly inside the click gesture for iOS Safari compatibility. */}
              <input
                ref={fileInputRef}
                type="file"
                accept={saveToLibrary && canUseLibrary ? MEDIA_IMAGE_ACCEPT : UPLOAD_ACCEPT}
                className="sr-only"
                tabIndex={-1}
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleFileUpload(file, false);
                }}
              />

              <div
                onDragOver={e => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFileUpload(e.dataTransfer.files?.[0], false);
                }}
                className={cn(
                  "flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
                  dragging ? "border-brand bg-brand-light" : "border-border2 bg-bg3",
                )}
              >
                <Upload size={20} aria-hidden="true" className="text-text-secondary" />
                <p className="font-heading text-sm text-text-bright">
                  Drop an image here or choose from your device
                </p>
                <p className="text-xs text-text-dim">
                  {saveToLibrary && canUseLibrary && libraryConfigured
                    ? "Saves to Media Library (PNG, JPEG, WebP, GIF, or AVIF, up to 25 MiB)."
                    : `One-off upload (not added to Media Library). PNG, JPEG, WebP or GIF, up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 size={14} aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Upload size={14} aria-hidden="true" />
                  )}
                  {uploading ? "Uploading..." : "Choose image"}
                </Button>
                {uploading && saveToLibrary && <Progress value={uploadProgress} className="mt-2 max-w-xs" />}
              </div>

              {canUseLibrary && (
                <div className="space-y-3 rounded-lg border border-border bg-bg3 p-3.5">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
                    <Checkbox
                      checked={saveToLibrary}
                      disabled={uploading || !libraryConfigured}
                      onCheckedChange={v => setSaveToLibrary(v === true)}
                    />
                    <span className="font-heading text-text-bright">Also save to Media Library</span>
                  </label>
                  {!libraryConfigured && (
                    <p className="text-xs text-text-dim">
                      Media library storage is not configured on the server; uploads use the
                      standard image endpoint.
                    </p>
                  )}

                  {saveToLibrary && libraryConfigured && (
                    <div className="grid grid-cols-1 gap-2.5 border-t border-border pt-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Title (defaults to filename)
                        </span>
                        <Input
                          value={uploadTitle}
                          onChange={e => setUploadTitle(e.target.value)}
                          maxLength={MEDIA_TITLE_MAX}
                          placeholder="Weekly Recap Header"
                          disabled={uploading}
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Category
                        </span>
                        <NativeSelect
                          value={uploadCategoryId}
                          onChange={e => setUploadCategoryId(e.target.value)}
                          disabled={uploading}
                        >
                          <NativeSelectOption value="">Uncategorized</NativeSelectOption>
                          {categories.map(c => (
                            <NativeSelectOption key={c.id} value={String(c.id)}>
                              {c.name}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>

                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Tags
                        </span>
                        <Input
                          value={uploadTagsText}
                          onChange={e => setUploadTagsText(e.target.value)}
                          placeholder="header, footer, banner"
                          disabled={uploading}
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Season (optional)
                        </span>
                        <NativeSelect
                          value={uploadConf}
                          onChange={e => setUploadConf(e.target.value)}
                          disabled={uploading}
                        >
                          <NativeSelectOption value="">None</NativeSelectOption>
                          {(seasonsQuery.data?.seasons ?? []).map(s => (
                            <NativeSelectOption key={s.conf} value={s.conf}>
                              {s.name} ({s.conf}){!s.listed ? " (Hidden)" : ""}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>

                      <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                        <span className="text-[10px] text-text-dim">Quick tags:</span>
                        {QUICK_EDITORIAL_TAGS.map(chip => {
                          const active = parseTagInput(uploadTagsText).includes(chip);
                          return (
                            <button
                              key={chip}
                              type="button"
                              disabled={uploading}
                              onClick={() => {
                                const current = parseTagInput(uploadTagsText);
                                const next = active
                                  ? current.filter(t => t !== chip)
                                  : [...current, chip];
                                setUploadTagsText(next.join(", "));
                              }}
                              className={cn(
                                "cursor-pointer rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                                active
                                  ? "border-brand/60 bg-brand-light text-text-bright"
                                  : "border-border text-text-secondary hover:bg-bg-input hover:text-text-bright",
                              )}
                            >
                              #{chip}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {duplicateExisting && duplicateFile && (
                <div className="space-y-2 rounded-lg border border-ccs-gold/40 bg-bg3 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-heading text-ccs-gold">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>{uploadError ?? "An identical image is already in the Media Library."}</span>
                  </div>
                  <div className="flex items-center gap-3 rounded border border-border bg-bg2 p-2">
                    <div
                      style={CHECKERBOARD_STYLE}
                      className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded"
                    >
                      <img
                        src={duplicateExisting.url}
                        alt={duplicateExisting.title}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-heading text-text-bright">
                        {duplicateExisting.title}
                      </div>
                      <div className="truncate font-mono text-[11px] text-text-dim">
                        {duplicateExisting.url}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={uploading}
                      onClick={() => {
                        applyPick(duplicateExisting.url, duplicateExisting.title, null);
                        setDuplicateFile(null);
                        setDuplicateExisting(null);
                        setUploadError(null);
                      }}
                    >
                      Use existing
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploading}
                      onClick={() => void handleFileUpload(duplicateFile, true)}
                    >
                      Upload anyway
                    </Button>
                  </div>
                </div>
              )}

              {uploadError && !duplicateExisting && <ErrorLine message={uploadError} />}

              <div className="space-y-1.5 border-t border-border pt-4">
                <label className="block font-heading text-[10px] text-text-secondary">
                  Or paste an image URL
                </label>
                <div className="flex gap-2">
                  <Input
                    value={pasteUrl}
                    onChange={e => setPasteUrl(e.target.value)}
                    inputMode="url"
                    placeholder="https://..."
                    disabled={uploading}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pasteUrl.trim() === "" || uploading}
                    onClick={() => applyPick(pasteUrl.trim(), altText || "Image", null)}
                  >
                    Use URL
                  </Button>
                </div>
              </div>
            </div>
          )}

          {tab === "library" && canUseLibrary && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-bg3 p-3">
                <div className="relative min-w-[200px] flex-1">
                  <Search
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-dim"
                  />
                  <Input
                    value={libSearch}
                    onChange={e => setLibSearch(e.target.value)}
                    placeholder="Search catalog images..."
                    className="pl-8"
                  />
                </div>
                <PillGroup
                  options={categoryOptions}
                  isActive={v => libCategory === v}
                  onSelect={v => setLibCategory(v)}
                />
              </div>

              {libraryQuery.isError ? (
                <ErrorLine message={errorMessage(libraryQuery.error)} />
              ) : libraryQuery.isPending ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-text-secondary">
                  <Spinner />
                  <span>Loading Media Library...</span>
                </div>
              ) : (libraryQuery.data?.items.length ?? 0) === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ImageOff />
                    </EmptyMedia>
                    <EmptyTitle>No matching images</EmptyTitle>
                    <EmptyDescription>
                      Audio and video files are excluded here. Try another category or search term.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-2">
                    {(libraryQuery.data?.items ?? []).map(asset => {
                      const picked = selectedUrl === asset.url;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => applyPick(asset.url, asset.title, null)}
                          className={cn(
                            "flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-bg2 text-left transition-colors hover:border-brand/60",
                            picked ? "border-brand ring-1 ring-brand" : "border-border",
                          )}
                        >
                          <div
                            style={CHECKERBOARD_STYLE}
                            className="flex h-24 w-full items-center justify-center overflow-hidden border-b border-border p-1"
                          >
                            <img
                              src={asset.url}
                              alt={asset.title}
                              loading="lazy"
                              decoding="async"
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                          <div className="p-2">
                            <div className="truncate font-heading text-xs text-text-bright">
                              {asset.title}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] text-text-dim">
                              <span>
                                {asset.width && asset.height
                                  ? `${asset.width}x${asset.height}`
                                  : formatBytes(asset.byteSize)}
                              </span>
                              {asset.conf && <Badge variant="muted">{asset.conf}</Badge>}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <CursorPager
                    pages={libPages}
                    nextCursor={libraryQuery.data?.nextCursor ?? null}
                  />
                </>
              )}
            </div>
          )}

          {tab === "team-logos" && canUseTeamLogos && (
            <TeamLogosBrowser
              mode="pick"
              selectedUrl={selectedUrl || null}
              onSelect={picked => applyPick(picked.url, picked.alt, picked.suggestedWidth)}
            />
          )}

          {tab === "game-assets" && (
            <GameAssetsBrowser
              mode="pick"
              selectedUrl={selectedUrl || null}
              onSelect={picked => applyPick(picked.url, picked.alt, picked.suggestedWidth)}
            />
          )}
        </div>

        {/* Insert options footer */}
        <div className="shrink-0 space-y-2.5 border-t border-border bg-bg3 px-5 py-3">
          {selectedUrl ? (
            mode === "markdown" ? (
              <>
                <div className="flex flex-col gap-3 md:flex-row md:items-end">
                  <div
                    style={CHECKERBOARD_STYLE}
                    className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded border border-border p-1"
                  >
                    <img
                      src={selectedUrl}
                      alt={altText}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>

                  <label className="min-w-[180px] flex-1">
                    <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                      Alt text
                    </span>
                    <Input
                      value={altText}
                      onChange={e => setAltText(e.target.value)}
                      placeholder="Describe the image..."
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="block font-heading text-[10px] text-text-secondary">
                      Display width
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {WIDTH_PRESETS.map(preset => {
                        const active =
                          customWidth.trim() === "" && width === preset.value ||
                          (preset.value !== null && effectiveWidth === preset.value);
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setWidth(preset.value);
                              setCustomWidth(preset.value !== null ? String(preset.value) : "");
                            }}
                            className={cn(
                              "cursor-pointer rounded border px-2 py-1 text-xs transition-colors",
                              active
                                ? "border-brand/60 bg-brand-light text-text-bright"
                                : "border-border text-text-secondary hover:bg-bg-input hover:text-text-bright",
                            )}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                      <Input
                        type="number"
                        min={1}
                        max={9999}
                        value={customWidth}
                        onChange={e => {
                          setCustomWidth(e.target.value);
                          if (e.target.value.trim() === "") setWidth(null);
                        }}
                        placeholder="Custom px"
                        aria-label="Custom pixel width"
                        className="h-7 w-24 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <code className="max-w-full truncate rounded bg-bg-input px-2 py-1 font-mono text-[11px] text-text-secondary md:max-w-[65%]">
                    {formatMarkdownImage(selectedUrl, altText, effectiveWidth)}
                  </code>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenChange(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="button" size="sm" onClick={confirm}>
                      Insert image
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    style={CHECKERBOARD_STYLE}
                    className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border border-border p-1"
                  >
                    <img
                      src={selectedUrl}
                      alt={altText}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-heading text-sm text-text-bright">
                      {altText || "Selected image"}
                    </div>
                    <div className="truncate font-mono text-[11px] text-text-dim">
                      {selectedUrl}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenChange(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={confirm}>
                    Select image
                  </Button>
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between gap-3 text-xs text-text-dim">
              <span>
                Select or upload an image above to{" "}
                {mode === "markdown" ? "set alt text and display width" : "use it here"}.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
