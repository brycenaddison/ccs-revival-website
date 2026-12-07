import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Plus, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  createMediaCategory,
  errorMessage,
  MEDIA_ACCEPT,
  MEDIA_CATEGORY_NAME_MAX,
  MEDIA_DEFAULT_LIMITS,
  MEDIA_DESCRIPTION_MAX,
  MEDIA_TITLE_MAX,
  mediaDuplicateConflict,
  uploadMediaAsset,
  type MediaAsset,
  type MediaCategory,
  type MediaLimits,
  type TeamLogoSeason,
} from "@/lib/api";
import { queryRoots } from "@/lib/queries";
import {
  CHECKERBOARD_STYLE,
  formatBytes,
  measureLocalMedia,
  parseTagInput,
  titleFromFilename,
} from "@/lib/media/format";
import { ErrorLine } from "../admin/adminUi";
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
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";

interface QueuedFile {
  localId: string;
  file: File;
  title: string;
  categoryId: string;
  tagsText: string;
  conf: string;
  description: string;
  status: "ready" | "uploading" | "done" | "error" | "duplicate";
  progress: number;
  error: string | null;
  duplicate: MediaAsset | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: readonly MediaCategory[];
  seasons: readonly TeamLogoSeason[];
  suggestedTags: readonly string[];
  limits?: MediaLimits;
  onUseExisting?: (asset: MediaAsset) => void;
}

let queueCounter = 1;

export function UploadAssetsDialog({
  open,
  onOpenChange,
  categories,
  seasons,
  suggestedTags,
  limits = MEDIA_DEFAULT_LIMITS,
  onUseExisting,
}: Props) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sharedCategoryId, setSharedCategoryId] = useState<string>("");
  const [inlineCatOpen, setInlineCatOpen] = useState(false);
  const [inlineCatName, setInlineCatName] = useState("");
  const [uploadingAll, setUploadingAll] = useState(false);

  const createCat = useMutation({
    mutationFn: (name: string) => createMediaCategory(name),
    onSuccess: async created => {
      setInlineCatName("");
      setInlineCatOpen(false);
      setSharedCategoryId(String(created.id));
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
        qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
      ]);
      toast.success(`Created category "${created.name}".`);
    },
  });

  const enqueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const additions: QueuedFile[] = Array.from(fileList).map(file => ({
      localId: `q-${queueCounter++}`,
      file,
      title: titleFromFilename(file.name),
      categoryId: sharedCategoryId,
      tagsText: "",
      conf: "",
      description: "",
      status: "ready",
      progress: 0,
      error: null,
      duplicate: null,
    }));
    setQueue(prev => [...prev, ...additions]);
  };

  const patchItem = (localId: string, patch: Partial<QueuedFile>) => {
    setQueue(prev => prev.map(item => (item.localId === localId ? { ...item, ...patch } : item)));
  };

  const removeItem = (localId: string) => {
    setQueue(prev => prev.filter(item => item.localId !== localId));
  };

  const uploadOne = async (item: QueuedFile, allowDuplicate = false): Promise<boolean> => {
    const trimmedTitle = item.title.trim();
    if (!trimmedTitle) {
      patchItem(item.localId, { status: "error", error: "Title is required." });
      return false;
    }

    patchItem(item.localId, {
      status: "uploading",
      progress: 0,
      error: null,
      duplicate: null,
    });

    try {
      const advisory = await measureLocalMedia(item.file);
      await uploadMediaAsset(
        {
          file: item.file,
          title: trimmedTitle,
          categoryId: item.categoryId === "" ? null : Number(item.categoryId),
          description: item.description.trim() || null,
          tags: parseTagInput(item.tagsText),
          conf: item.conf || null,
          ...advisory,
          allowDuplicate,
        },
        {
          onProgress: fraction => {
            patchItem(item.localId, { progress: Math.round(fraction * 100) });
          },
        },
      );

      patchItem(item.localId, { status: "done", progress: 100, error: null, duplicate: null });
      return true;
    } catch (err) {
      const dup = mediaDuplicateConflict(err);
      if (dup) {
        patchItem(item.localId, {
          status: "duplicate",
          progress: 0,
          error: dup.error,
          duplicate: dup.existing,
        });
        return false;
      }
      patchItem(item.localId, {
        status: "error",
        progress: 0,
        error: errorMessage(err),
        duplicate: null,
      });
      return false;
    }
  };

  const uploadPending = async () => {
    const targets = queue.filter(i => i.status === "ready" || i.status === "error");
    if (targets.length === 0) return;

    setUploadingAll(true);
    let succeeded = 0;
    for (const item of targets) {
      if (await uploadOne(item, false)) succeeded += 1;
    }
    setUploadingAll(false);

    if (succeeded > 0) {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
        qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
      ]);
      toast.success(
        succeeded === 1 ? "Uploaded 1 asset to the Media Library." : `Uploaded ${succeeded} assets.`,
      );
    }
  };

  const retryDuplicateAnyway = async (item: QueuedFile) => {
    setUploadingAll(true);
    const ok = await uploadOne(item, true);
    setUploadingAll(false);
    if (ok) {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
        qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
      ]);
      toast.success(`Uploaded "${item.title.trim()}".`);
    }
  };

  const pendingCount = queue.filter(i => i.status === "ready" || i.status === "error").length;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!uploadingAll) onOpenChange(next);
      }}
    >
      <DialogContent
        showCloseButton={!uploadingAll}
        className="top-1/2 left-1/2 flex max-h-[90dvh] w-[calc(100vw-24px)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border p-0"
      >
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4 pr-12">
          <DialogTitle className="font-display text-lg text-text-bright">
            Upload to Media Library
          </DialogTitle>
          <DialogDescription>
            Images up to {formatBytes(limits.image)}, audio up to {formatBytes(limits.audio)}, and
            video up to {formatBytes(limits.video)}. SVG and font files are not accepted.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <input
            ref={inputRef}
            type="file"
            accept={MEDIA_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={e => {
              enqueueFiles(e.target.files);
              e.target.value = "";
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
              enqueueFiles(e.dataTransfer.files);
            }}
            className={cn(
              "flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
              dragging ? "border-brand bg-brand-light" : "border-border2 bg-bg3",
            )}
          >
            <Upload size={22} aria-hidden="true" className="text-text-secondary" />
            <p className="font-heading text-sm text-text-bright">
              Drag and drop files here, or choose from your device
            </p>
            <p className="text-xs text-text-dim">
              PNG, JPEG, WebP, GIF, AVIF, WebM, MP4, MP3, OGG, WAV, or M4A
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploadingAll}
              onClick={() => inputRef.current?.click()}
            >
              Choose files
            </Button>
          </div>

          {/* Shared default category + inline create */}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-border bg-bg3 p-3">
            <label className="min-w-[200px] flex-1">
              <span className="mb-1 block font-heading text-[10px] font-medium text-text-secondary">
                Default category for added files
              </span>
              <NativeSelect
                value={sharedCategoryId}
                onChange={e => {
                  const val = e.target.value;
                  setSharedCategoryId(val);
                  setQueue(prev =>
                    prev.map(i => (i.status === "ready" && i.categoryId === "" ? { ...i, categoryId: val } : i)),
                  );
                }}
                disabled={uploadingAll}
              >
                <NativeSelectOption value="">Uncategorized</NativeSelectOption>
                {categories.map(c => (
                  <NativeSelectOption key={c.id} value={String(c.id)}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploadingAll}
              onClick={() => setInlineCatOpen(v => !v)}
            >
              <Plus size={13} aria-hidden="true" />
              New category
            </Button>
          </div>

          {inlineCatOpen && (
            <form
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-bg2 p-3"
              onSubmit={e => {
                e.preventDefault();
                if (inlineCatName.trim() !== "" && !createCat.isPending) {
                  createCat.mutate(inlineCatName.trim());
                }
              }}
            >
              <Input
                value={inlineCatName}
                onChange={e => setInlineCatName(e.target.value)}
                maxLength={MEDIA_CATEGORY_NAME_MAX}
                placeholder="Category name..."
                aria-label="Category name"
                className="min-w-[180px] flex-1"
              />
              <Button
                type="submit"
                size="sm"
                disabled={inlineCatName.trim() === "" || createCat.isPending}
              >
                {createCat.isPending ? "Creating..." : "Create"}
              </Button>
              <ErrorLine message={createCat.error ? errorMessage(createCat.error) : null} />
            </form>
          )}

          {queue.length > 0 && (
            <div className="space-y-3">
              {queue.map(item => (
                <div
                  key={item.localId}
                  className="space-y-2.5 rounded-lg border border-border bg-bg3 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-heading text-sm text-text-bright">
                        {item.file.name}
                      </div>
                      <div className="font-mono text-xs text-text-dim">
                        {formatBytes(item.file.size)} · {item.file.type || "unknown type"}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {item.status === "done" && (
                        <Badge variant="outline" className="border-ccs-green/50 text-ccs-green">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          Uploaded
                        </Badge>
                      )}
                      {item.status === "uploading" && (
                        <Badge variant="muted">{item.progress}%</Badge>
                      )}
                      {item.status !== "uploading" && (
                        <Button
                          type="button"
                          variant="quiet"
                          size="inline"
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => removeItem(item.localId)}
                        >
                          <X size={14} aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {item.status === "uploading" && <Progress value={item.progress} />}

                  {item.status === "duplicate" && item.duplicate && (
                    <div className="space-y-2 rounded-md border border-ccs-gold/40 bg-bg2 p-3 text-xs">
                      <div className="flex items-center gap-1.5 font-heading text-ccs-gold">
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{item.error ?? "An identical asset already exists in the library."}</span>
                      </div>
                      <div className="flex items-center gap-3 rounded border border-border bg-bg3 p-2">
                        {item.duplicate.mediaKind === "image" && (
                          <div
                            style={CHECKERBOARD_STYLE}
                            className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded"
                          >
                            <img
                              src={item.duplicate.url}
                              alt={item.duplicate.title}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-heading text-text-bright">
                            {item.duplicate.title}
                          </div>
                          <div className="truncate font-mono text-[11px] text-text-dim">
                            {item.duplicate.url}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {onUseExisting && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={uploadingAll}
                            onClick={() => {
                              const existing = item.duplicate!;
                              removeItem(item.localId);
                              onOpenChange(false);
                              onUseExisting(existing);
                            }}
                          >
                            Use existing
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploadingAll}
                          onClick={() => void retryDuplicateAnyway(item)}
                        >
                          Upload anyway
                        </Button>
                      </div>
                    </div>
                  )}

                  {item.status === "error" && item.error && <ErrorLine message={item.error} />}

                  {item.status !== "done" && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Title
                        </span>
                        <Input
                          value={item.title}
                          onChange={e => patchItem(item.localId, { title: e.target.value })}
                          maxLength={MEDIA_TITLE_MAX}
                          disabled={item.status === "uploading"}
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Category
                        </span>
                        <NativeSelect
                          value={item.categoryId}
                          onChange={e => patchItem(item.localId, { categoryId: e.target.value })}
                          disabled={item.status === "uploading"}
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
                          Tags (comma-separated)
                        </span>
                        <Input
                          value={item.tagsText}
                          onChange={e => patchItem(item.localId, { tagsText: e.target.value })}
                          placeholder="overlay, holiday, header"
                          disabled={item.status === "uploading"}
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Season (optional)
                        </span>
                        <NativeSelect
                          value={item.conf}
                          onChange={e => patchItem(item.localId, { conf: e.target.value })}
                          disabled={item.status === "uploading"}
                        >
                          <NativeSelectOption value="">None</NativeSelectOption>
                          {seasons.map(s => (
                            <NativeSelectOption key={s.conf} value={s.conf}>
                              {s.name} ({s.conf}){!s.listed ? " (Hidden)" : ""}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>

                      <label className="block sm:col-span-2">
                        <span className="mb-1 block font-heading text-[10px] text-text-secondary">
                          Description (optional)
                        </span>
                        <Textarea
                          rows={2}
                          value={item.description}
                          onChange={e => patchItem(item.localId, { description: e.target.value })}
                          maxLength={MEDIA_DESCRIPTION_MAX}
                          placeholder="Usage notes, stinger cut point, or target overlay resolution..."
                          disabled={item.status === "uploading"}
                        />
                      </label>

                      {suggestedTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 sm:col-span-2">
                          <span className="mr-1 text-[10px] text-text-dim">Suggested tags:</span>
                          {suggestedTags.slice(0, 10).map(tag => (
                            <button
                              key={tag}
                              type="button"
                              disabled={item.status === "uploading"}
                              onClick={() => {
                                const current = parseTagInput(item.tagsText);
                                if (current.includes(tag)) return;
                                patchItem(item.localId, {
                                  tagsText: [...current, tag].join(", "),
                                });
                              }}
                              className="cursor-pointer rounded-full border border-border px-2 py-0.5 text-[10px] text-text-secondary hover:bg-bg-input hover:text-text-bright"
                            >
                              +{tag}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-bg3 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploadingAll || queue.length === 0}
            onClick={() => setQueue([])}
          >
            Clear queue
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploadingAll}
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pendingCount === 0 || uploadingAll}
              onClick={() => void uploadPending()}
            >
              {uploadingAll
                ? "Uploading..."
                : pendingCount === 1
                  ? "Upload 1 file"
                  : `Upload ${pendingCount} files`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
