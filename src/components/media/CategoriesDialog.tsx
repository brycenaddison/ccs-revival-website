import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  ApiError,
  createMediaCategory,
  deleteMediaCategory,
  errorMessage,
  MEDIA_CATEGORY_NAME_MAX,
  renameMediaCategory,
  reorderMediaCategories,
  type MediaCategory,
} from "@/lib/api";
import { queries, queryRoots } from "@/lib/queries";
import { MoveButtons } from "../MoveButtons";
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
import { Spinner } from "@/components/ui/spinner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CategoriesDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const list = useQuery({ ...queries.mediaCategories(), enabled: open });
  const categories = list.data ?? [];

  const [newName, setNewName] = useState("");
  const [draftNames, setDraftNames] = useState<Record<number, string>>({});
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [reassignTo, setReassignTo] = useState<string>("");

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryRoots.mediaCategories }),
      qc.invalidateQueries({ queryKey: queryRoots.mediaAssets }),
    ]);
  };

  const create = useMutation({
    mutationFn: (name: string) => createMediaCategory(name),
    onSuccess: async created => {
      setNewName("");
      await invalidate();
      toast.success(`Added category "${created.name}".`);
    },
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => renameMediaCategory(id, name),
    onSuccess: async updated => {
      setDraftNames(prev => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      await invalidate();
      toast.success(`Renamed category to "${updated.name}".`);
    },
  });

  const reorder = useMutation({
    mutationFn: (ids: number[]) => reorderMediaCategories(ids),
    onSuccess: async () => {
      await invalidate();
      toast.success("Updated category order.");
    },
    onError: async err => {
      // If another staff member added or removed a category, refresh the list before retrying.
      if (err instanceof ApiError && err.status === 400) {
        await qc.invalidateQueries({ queryKey: queryRoots.mediaCategories });
      }
    },
  });

  const remove = useMutation({
    mutationFn: ({ id, target }: { id: number; target: number | null }) =>
      deleteMediaCategory(id, target),
    onSuccess: async () => {
      setDeletingId(null);
      setReassignTo("");
      await invalidate();
      toast.success("Deleted category.");
    },
  });

  const busy = create.isPending || rename.isPending || reorder.isPending || remove.isPending;
  const failure = create.error ?? rename.error ?? reorder.error ?? remove.error;

  const moveCategory = (index: number, step: -1 | 1) => {
    const nextIndex = index + step;
    if (nextIndex < 0 || nextIndex >= categories.length) return;
    const ids = categories.map(c => c.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIndex, 0, moved);
    reorder.mutate(ids);
  };

  const deletingCategory: MediaCategory | null =
    deletingId !== null ? (categories.find(c => c.id === deletingId) ?? null) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="top-1/2 left-1/2 max-h-[85dvh] w-[calc(100vw-24px)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border p-5"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="font-display text-lg text-text-bright">
            Manage categories
          </DialogTitle>
          <DialogDescription>
            Categories control filter pills and upload choices. Renaming keeps existing asset links
            intact.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4">
          <form
            className="flex gap-2"
            onSubmit={e => {
              e.preventDefault();
              if (newName.trim() !== "" && !busy) create.mutate(newName.trim());
            }}
          >
            <Input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              maxLength={MEDIA_CATEGORY_NAME_MAX}
              placeholder="New category name..."
              aria-label="New category name"
              disabled={busy}
            />
            <Button type="submit" size="sm" disabled={newName.trim() === "" || busy}>
              <Plus size={14} aria-hidden="true" />
              Add
            </Button>
          </form>

          {list.isError ? (
            <ErrorLine message={`Couldn't load categories: ${errorMessage(list.error)}`} />
          ) : list.isPending ? (
            <div className="flex items-center gap-2 py-6 text-sm text-text-secondary">
              <Spinner />
              <span>Loading categories...</span>
            </div>
          ) : categories.length === 0 ? (
            <p className="text-sm text-text-dim">No categories yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-bg3">
              {categories.map((cat, index) => {
                const draft = draftNames[cat.id] ?? cat.name;
                const dirty = draft.trim() !== "" && draft.trim() !== cat.name;
                const isDeleting = deletingId === cat.id;

                return (
                  <div key={cat.id} className="space-y-2 p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <MoveButtons
                        variant="quiet"
                        isFirst={index === 0}
                        isLast={index === categories.length - 1}
                        upLabel={`Move ${cat.name} up`}
                        downLabel={`Move ${cat.name} down`}
                        disabled={busy}
                        onMove={step => moveCategory(index, step)}
                      />

                      <Input
                        value={draft}
                        onChange={e =>
                          setDraftNames(prev => ({ ...prev, [cat.id]: e.target.value }))
                        }
                        maxLength={MEDIA_CATEGORY_NAME_MAX}
                        aria-label={`Category name for ${cat.name}`}
                        disabled={busy}
                        className="h-8 min-w-[140px] flex-1"
                      />

                      <Badge variant="muted">{cat.assetCount} active</Badge>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!dirty || busy}
                        onClick={() => rename.mutate({ id: cat.id, name: draft.trim() })}
                      >
                        Save
                      </Button>

                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setDeletingId(isDeleting ? null : cat.id);
                          setReassignTo("");
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Delete
                      </Button>
                    </div>

                    {isDeleting && deletingCategory && (
                      <div className="space-y-2.5 rounded-md border border-ccs-red/30 bg-bg2 p-3 text-xs">
                        <p className="text-text">
                          Delete <strong>{deletingCategory.name}</strong>? Choose what happens to
                          any assets currently in this category:
                        </p>
                        <NativeSelect
                          value={reassignTo}
                          onChange={e => setReassignTo(e.target.value)}
                          aria-label="Reassign assets to category"
                          disabled={busy}
                        >
                          <NativeSelectOption value="">
                            Leave assets uncategorized
                          </NativeSelectOption>
                          {categories
                            .filter(other => other.id !== cat.id)
                            .map(other => (
                              <NativeSelectOption key={other.id} value={String(other.id)}>
                                Reassign assets to {other.name}
                              </NativeSelectOption>
                            ))}
                        </NativeSelect>
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => setDeletingId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              remove.mutate({
                                id: cat.id,
                                target: reassignTo === "" ? null : Number(reassignTo),
                              })
                            }
                          >
                            {remove.isPending ? "Deleting..." : "Confirm delete"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <ErrorLine message={failure ? errorMessage(failure) : null} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
