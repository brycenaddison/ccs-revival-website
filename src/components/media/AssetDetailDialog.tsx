import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  archiveMediaAsset,
  deleteMediaAsset,
  errorMessage,
  MEDIA_DESCRIPTION_MAX,
  MEDIA_IMAGE_WARN_BYTES,
  MEDIA_TITLE_MAX,
  mediaRevisionConflict,
  unarchiveMediaAsset,
  updateMediaAsset,
  type MediaAsset,
  type MediaAssetPatchInput,
  type MediaCategory,
  type TeamLogoSeason,
} from "@/lib/api";
import { queryRoots } from "@/lib/queries";
import { formatBytes, formatDurationMs, formatMarkdownImage, parseTagInput } from "@/lib/media/format";
import { MediaAssetPreview } from "./MediaAssetPreview";
import { CopyAction } from "../CopyAction";
import { ConfirmButton } from "../ConfirmButton";
import { PlayerLink } from "../profile/PlayerLink";
import { ErrorLine } from "../admin/adminUi";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  asset: MediaAsset | null;
  categories: readonly MediaCategory[];
  seasons: readonly TeamLogoSeason[];
  isSiteAdmin: boolean;
  onClose: () => void;
  onUpdated: (asset: MediaAsset) => void;
  onDeleted: (id: number) => void;
}

export function AssetDetailDialog({
  asset,
  categories,
  seasons,
  isSiteAdmin,
  onClose,
  onUpdated,
  onDeleted,
}: Props) {
  const qc = useQueryClient();

  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [conf, setConf] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [description, setDescription] = useState("");

  const changes = useMemo<MediaAssetPatchInput>(() => {
    if (!asset) return {};
    const out: MediaAssetPatchInput = {};
    const trimmedTitle = title.trim();
    const nextCat = categoryId === "" ? null : Number(categoryId);
    const nextConf = conf.trim() === "" ? null : conf.trim();
    const nextDesc = description.trim() === "" ? null : description.trim();
    const nextTags = parseTagInput(tagsText);

    if (trimmedTitle !== asset.title) out.title = trimmedTitle;
    if (nextCat !== asset.categoryId) out.categoryId = nextCat;
    if (nextConf !== asset.conf) out.conf = nextConf;
    if (nextDesc !== asset.description) out.description = nextDesc;
    if (JSON.stringify(nextTags) !== JSON.stringify(asset.tags)) out.tags = nextTags;
    return out;
  }, [asset, title, categoryId, conf, description, tagsText]);

  const dirty = Object.keys(changes).length > 0;
  const canSave = asset !== null && title.trim() !== "" && dirty;

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
      qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
    ]);
  };

  const save = useMutation({
    mutationFn: () => {
      if (!asset) return Promise.reject(new Error("No asset selected."));
      return updateMediaAsset(asset.id, { ...changes, expectedRevision: asset.revision });
    },
    onSuccess: async updated => {
      await invalidate();
      onUpdated(updated);
      toast.success(`Saved "${updated.title}".`);
    },
  });

  const archive = useMutation({
    mutationFn: (nextArchived: boolean) => {
      if (!asset) return Promise.reject(new Error("No asset selected."));
      return nextArchived ? archiveMediaAsset(asset.id) : unarchiveMediaAsset(asset.id);
    },
    onSuccess: async updated => {
      await invalidate();
      onUpdated(updated);
      toast.success(
        updated.archivedAt ? `Archived "${updated.title}".` : `Restored "${updated.title}".`,
      );
    },
  });

  const permanentDelete = useMutation({
    mutationFn: () => {
      if (!asset) return Promise.reject(new Error("No asset selected."));
      return deleteMediaAsset(asset.id);
    },
    onSuccess: async () => {
      const deletedId = asset?.id ?? 0;
      const deletedTitle = asset?.title ?? "asset";
      await invalidate();
      onDeleted(deletedId);
      toast.success(`Permanently deleted "${deletedTitle}".`);
    },
  });

  useEffect(() => {
    if (!asset) return;
    setTitle(asset.title);
    setCategoryId(asset.categoryId === null ? "" : String(asset.categoryId));
    setConf(asset.conf ?? "");
    setTagsText(asset.tags.join(", "));
    setDescription(asset.description ?? "");
    save.reset();
    archive.reset();
    permanentDelete.reset();
  }, [asset?.id, asset?.revision]);

  const busy = save.isPending || archive.isPending || permanentDelete.isPending;
  const revisionConflict = save.error ? mediaRevisionConflict(save.error) : null;
  const failure = revisionConflict ? null : (save.error ?? archive.error ?? permanentDelete.error);

  if (!asset) return null;

  const oversized = asset.mediaKind === "image" && asset.byteSize > MEDIA_IMAGE_WARN_BYTES;
  const durationLabel = formatDurationMs(asset.durationMs);

  return (
    <Dialog open={asset !== null} onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent
        showCloseButton={!busy}
        className="top-1/2 left-1/2 max-h-[90dvh] w-[calc(100vw-24px)] max-w-4xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border p-0"
      >
        <DialogHeader className="border-b border-border px-5 py-4 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-display text-lg text-text-bright">
              {asset.title}
            </DialogTitle>
            <Badge variant="muted" className="font-mono">
              rev {asset.revision}
            </Badge>
            {asset.archivedAt && <Badge>Archived</Badge>}
          </div>
          <DialogDescription className="font-mono text-xs">
            {asset.originalFilename}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-12">
          {/* Left column: preview, copy links, file facts */}
          <div className="space-y-3 lg:col-span-6">
            <MediaAssetPreview
              asset={asset}
              interactive
              className="h-64 w-full rounded-lg border border-border"
            />

            <div className="space-y-2 rounded-lg border border-border bg-bg3 p-3">
              <div className="font-heading text-[10px] text-text-secondary">
                Direct immutable URL
              </div>
              <code className="block break-all rounded bg-bg-input px-2.5 py-2 font-mono text-xs text-text">
                {asset.url}
              </code>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <CopyAction
                  text={asset.url}
                  title="Copy direct URL"
                  label="Copy URL"
                  message="Copied direct URL."
                  onReport={m => toast.success(m)}
                  onError={m => toast.error(m)}
                />
                {asset.mediaKind === "image" && (
                  <CopyAction
                    text={formatMarkdownImage(asset.url, asset.title, null)}
                    title="Copy Markdown image"
                    label="Copy Markdown"
                    message="Copied Markdown image."
                    onReport={m => toast.success(m)}
                    onError={m => toast.error(m)}
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-bg3 p-3 text-xs">
              <div>
                <span className="text-text-dim">Type: </span>
                <span className="font-mono text-text-bright">{asset.mimeType}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-text-dim">Size: </span>
                <span className="font-mono text-text-bright">{formatBytes(asset.byteSize)}</span>
                {oversized && (
                  <Badge variant="outline" className="border-ccs-gold/60 text-ccs-gold">
                    &gt; 5 MiB
                  </Badge>
                )}
              </div>
              <div>
                <span className="text-text-dim">Dimensions: </span>
                <span className="font-mono text-text-bright">
                  {asset.width && asset.height ? `${asset.width} x ${asset.height}` : "N/A"}
                </span>
              </div>
              <div>
                <span className="text-text-dim">Duration: </span>
                <span className="font-mono text-text-bright">{durationLabel ?? "N/A"}</span>
              </div>
              <div className="col-span-2">
                <span className="text-text-dim">Uploaded by: </span>
                {asset.uploadedBy ? (
                  <PlayerLink
                    profileId={asset.uploadedBy.profileId}
                    className="text-text-bright no-underline hover:text-brand"
                  >
                    {asset.uploadedBy.name ?? `Profile #${asset.uploadedBy.profileId}`}
                  </PlayerLink>
                ) : (
                  <span className="text-text-secondary">Imported</span>
                )}
              </div>
            </div>
          </div>

          {/* Right column: metadata editor & lifecycle */}
          <div className="space-y-4 lg:col-span-6">
            <form
              className="space-y-3"
              onSubmit={e => {
                e.preventDefault();
                if (canSave && !busy) save.mutate();
              }}
            >
              <label className="block">
                <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                  Title
                </span>
                <Input
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  maxLength={MEDIA_TITLE_MAX}
                  disabled={busy}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                    Category
                  </span>
                  <NativeSelect
                    value={categoryId}
                    onChange={e => setCategoryId(e.target.value)}
                    disabled={busy}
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
                    Season (optional)
                  </span>
                  <NativeSelect
                    value={conf}
                    onChange={e => setConf(e.target.value)}
                    disabled={busy}
                  >
                    <NativeSelectOption value="">None (global)</NativeSelectOption>
                    {seasons.map(s => (
                      <NativeSelectOption key={s.conf} value={s.conf}>
                        {s.name} ({s.conf}){!s.listed ? " (Hidden)" : ""}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                  Tags (comma-separated, max 12)
                </span>
                <Input
                  value={tagsText}
                  onChange={e => setTagsText(e.target.value)}
                  placeholder="overlay, holiday, header"
                  disabled={busy}
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                  Description / usage notes
                </span>
                <Textarea
                  rows={3}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  maxLength={MEDIA_DESCRIPTION_MAX}
                  disabled={busy}
                />
              </label>

              {revisionConflict && (
                <Alert variant="warning">
                  <AlertTitle>This asset was updated elsewhere</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>
                      {revisionConflict.error} (latest revision: {revisionConflict.currentRevision}).
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        save.reset();
                        void invalidate();
                        onClose();
                      }}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      Reload library
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <ErrorLine message={failure ? errorMessage(failure) : null} />

              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={!canSave || busy}>
                  {save.isPending ? "Saving..." : "Save changes"}
                </Button>
                {dirty && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      save.reset();
                      setTitle(asset.title);
                      setCategoryId(asset.categoryId === null ? "" : String(asset.categoryId));
                      setConf(asset.conf ?? "");
                      setTagsText(asset.tags.join(", "));
                      setDescription(asset.description ?? "");
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </form>

            <div className="space-y-2.5 border-t border-border pt-4">
              <div className="font-heading text-[10px] text-text-secondary">Lifecycle</div>
              <p className="text-xs text-text-dim">
                Archiving hides this asset from default browsing while keeping its immutable file
                URL live for existing articles and OBS scenes.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {asset.archivedAt ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => archive.mutate(false)}
                    >
                      <ArchiveRestore size={14} aria-hidden="true" />
                      {archive.isPending ? "Restoring..." : "Restore from archive"}
                    </Button>

                    {isSiteAdmin && (
                      <ConfirmButton
                        title={`Delete "${asset.title}" permanently?`}
                        description={
                          <>
                            This removes the database record and unlinks the file from disk. Any
                            existing articles or OBS scenes referencing{" "}
                            <code className="font-mono text-xs">{asset.url}</code> will break.
                          </>
                        }
                        confirmLabel="Delete permanently"
                        onConfirm={() => permanentDelete.mutate()}
                        disabled={busy}
                        trigger={
                          <Button type="button" variant="destructive" size="sm" disabled={busy}>
                            <Trash2 size={14} aria-hidden="true" />
                            {permanentDelete.isPending ? "Deleting..." : "Delete permanently"}
                          </Button>
                        }
                      />
                    )}
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => archive.mutate(true)}
                  >
                    <Archive size={14} aria-hidden="true" />
                    {archive.isPending ? "Archiving..." : "Archive asset"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
