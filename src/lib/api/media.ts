/**
 * Media Asset Library API: `/media/assets`, `/media/categories`, and `/media/team-logos`.
 *
 * Every `/media/*` route sits behind OAuth-gated credentialed CORS and returns
 * `Cache-Control: private, no-store`, so reads pass `cache: "no-store"` through
 * `credentialedRequest`.
 *
 * `uploadMediaAsset` uses `XMLHttpRequest` instead of `fetch` so callers get real-time upload
 * progress bars for large video and audio files (up to 150 MiB). It sends the mandatory
 * `X-CCS-Media-Upload: 1` header so browsers enforce a CORS preflight before transmitting cookies
 * on a `multipart/form-data` request, and never sets `Content-Type` manually so the browser emits
 * the multipart boundary.
 */

import { credentialedRequest } from "./credentialed";
import { API_BASE, ApiError, errorBody, errorDetail, type RequestOpts } from "./http";

// ------------------------------------------------------------------ constants

export const MEDIA_KINDS = ["image", "video", "audio"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const MEDIA_SORTS = ["newest", "oldest", "name", "size"] as const;
export type MediaSort = (typeof MEDIA_SORTS)[number];

export const MEDIA_TITLE_MAX = 120;
export const MEDIA_DESCRIPTION_MAX = 500;
export const MEDIA_TAG_MAX = 32;
export const MEDIA_TAGS_MAX = 12;
export const MEDIA_QUERY_MAX = 120;
export const MEDIA_CATEGORY_NAME_MAX = 40;
export const MEDIA_PAGE_LIMIT_DEFAULT = 36;
export const MEDIA_PAGE_LIMIT_MAX = 100;

/** Soft size warning threshold for image assets so producers notice oversized raw exports. */
export const MEDIA_IMAGE_WARN_BYTES = 5 * 1024 * 1024;

export const MEDIA_DEFAULT_LIMITS: Readonly<MediaLimits> = {
  image: 26_214_400, // 25 MiB
  video: 157_286_400, // 150 MiB
  audio: 52_428_800, // 50 MiB
};

export const MEDIA_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export const MEDIA_VIDEO_TYPES = ["video/webm", "video/mp4"] as const;

export const MEDIA_AUDIO_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/mp4",
  "audio/x-m4a",
] as const;

export const MEDIA_IMAGE_ACCEPT = MEDIA_IMAGE_TYPES.join(",");
export const MEDIA_ACCEPT = [
  ...MEDIA_IMAGE_TYPES,
  ...MEDIA_VIDEO_TYPES,
  ...MEDIA_AUDIO_TYPES,
].join(",");

export function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === "string" && (MEDIA_KINDS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------- types

export interface MediaCategory {
  id: number;
  slug: string;
  name: string;
  position: number;
  /** Count of active (non-archived) assets assigned to this category. */
  assetCount: number;
}

export interface MediaAssetUploader {
  profileId: number;
  name: string | null;
}

export interface MediaAsset {
  id: number;
  title: string;
  description: string | null;
  categoryId: number | null;
  tags: string[];
  conf: string | null;
  mediaKind: MediaKind;
  mimeType: string;
  originalFilename: string;
  byteSize: number;
  sha256: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  revision: number;
  url: string;
  archivedAt: string | null;
  uploadedBy: MediaAssetUploader | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaLimits {
  image: number;
  video: number;
  audio: number;
}

export interface MediaAssetListResponse {
  configured: boolean;
  categories: MediaCategory[];
  items: MediaAsset[];
  nextCursor: string | null;
  tags: string[];
  limits: MediaLimits;
}

export interface MediaAssetsQuery {
  q?: string;
  category?: number | string;
  kind?: MediaKind;
  conf?: string;
  tag?: string;
  includeArchived?: boolean;
  sort?: MediaSort;
  cursor?: string | null;
  limit?: number;
}

export interface MediaAssetUploadInput {
  file: File;
  title: string;
  categoryId?: number | null;
  description?: string | null;
  tags?: readonly string[];
  conf?: string | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  allowDuplicate?: boolean;
}

export interface MediaUploadOpts {
  signal?: AbortSignal;
  onProgress?: (fraction: number, loaded: number, total: number) => void;
}

export interface MediaAssetPatchInput {
  title?: string;
  description?: string | null;
  categoryId?: number | null;
  tags?: readonly string[];
  conf?: string | null;
  expectedRevision?: number;
}

export interface TeamLogoSeason {
  conf: string;
  name: string;
  shortname: string | null;
  codename: string | null;
  active: boolean;
  listed: boolean;
}

export interface TeamLogoEntry {
  id: number;
  conf: string;
  code: string;
  name: string;
  logo: string | null;
  color: string | null;
  colorSecondary: string | null;
}

export interface TeamLogosResponse {
  seasons: TeamLogoSeason[];
  teams: TeamLogoEntry[];
}

export interface TeamLogosQuery {
  conf?: string;
  q?: string;
  includeMissing?: boolean;
}

export interface MediaDuplicateConflict {
  code: "duplicate_asset";
  error: string;
  existing: MediaAsset;
}

export interface MediaRevisionConflict {
  code: "revision_conflict";
  error: string;
  currentRevision: number;
}

// ----------------------------------------------------------------- normalizing

type Raw = Record<string, unknown>;

const asRaw = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const intOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null;
const int = (v: unknown, fallback = 0): number => intOrNull(v) ?? fallback;

function mapCategory(raw: unknown): MediaCategory | null {
  const c = asRaw(raw);
  const id = intOrNull(c.id);
  const name = str(c.name);
  if (id === null || id <= 0 || name === "") return null;
  return {
    id,
    slug: str(c.slug),
    name,
    position: int(c.position, 0),
    assetCount: Math.max(0, int(c.assetCount, 0)),
  };
}

function mapUploader(raw: unknown): MediaAssetUploader | null {
  if (!raw || typeof raw !== "object") return null;
  const u = asRaw(raw);
  const profileId = intOrNull(u.profileId);
  if (profileId === null || profileId <= 0) return null;
  return {
    profileId,
    name: strOrNull(u.name),
  };
}

function mapAsset(raw: unknown): MediaAsset | null {
  const a = asRaw(raw);
  const id = intOrNull(a.id);
  const url = str(a.url);
  if (id === null || id <= 0 || url === "" || !isMediaKind(a.mediaKind)) return null;
  return {
    id,
    title: str(a.title),
    description: strOrNull(a.description),
    categoryId: intOrNull(a.categoryId),
    tags: Array.isArray(a.tags)
      ? a.tags.filter((t): t is string => typeof t === "string" && t !== "")
      : [],
    conf: strOrNull(a.conf),
    mediaKind: a.mediaKind,
    mimeType: str(a.mimeType),
    originalFilename: str(a.originalFilename),
    byteSize: Math.max(0, int(a.byteSize, 0)),
    sha256: str(a.sha256),
    width: intOrNull(a.width),
    height: intOrNull(a.height),
    durationMs: intOrNull(a.durationMs),
    revision: Math.max(1, int(a.revision, 1)),
    url,
    archivedAt: strOrNull(a.archivedAt),
    uploadedBy: mapUploader(a.uploadedBy),
    createdAt: str(a.createdAt),
    updatedAt: str(a.updatedAt),
  };
}

function mapAssetOrThrow(raw: unknown, path: string): MediaAsset {
  const mapped = mapAsset(raw);
  if (!mapped) throw new ApiError(500, path, "Unexpected media asset payload from server.");
  return mapped;
}

function mapLimits(raw: unknown): MediaLimits {
  const l = asRaw(raw);
  return {
    image: int(l.image, MEDIA_DEFAULT_LIMITS.image),
    video: int(l.video, MEDIA_DEFAULT_LIMITS.video),
    audio: int(l.audio, MEDIA_DEFAULT_LIMITS.audio),
  };
}

function mapTeamLogoSeason(raw: unknown): TeamLogoSeason | null {
  const s = asRaw(raw);
  const conf = str(s.conf);
  if (conf === "") return null;
  return {
    conf,
    name: str(s.name, conf),
    shortname: strOrNull(s.shortname),
    codename: strOrNull(s.codename),
    active: s.active === true,
    listed: s.listed !== false,
  };
}

function mapTeamLogoEntry(raw: unknown): TeamLogoEntry | null {
  const t = asRaw(raw);
  const id = intOrNull(t.id);
  const conf = str(t.conf);
  if (id === null || id <= 0 || conf === "") return null;
  return {
    id,
    conf,
    code: str(t.code),
    name: str(t.name),
    logo: strOrNull(t.logo),
    color: strOrNull(t.color),
    colorSecondary: strOrNull(t.colorSecondary),
  };
}

// ----------------------------------------------------------------- error helpers

export function mediaErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const code = asRaw(error.body).code;
  return typeof code === "string" && code !== "" ? code : null;
}

export function mediaDuplicateConflict(error: unknown): MediaDuplicateConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = asRaw(error.body);
  if (body.code !== "duplicate_asset") return null;
  const existing = mapAsset(body.existing);
  if (!existing) return null;
  return {
    code: "duplicate_asset",
    error: str(body.error, error.detail),
    existing,
  };
}

export function mediaRevisionConflict(error: unknown): MediaRevisionConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = asRaw(error.body);
  if (body.code !== "revision_conflict") return null;
  const currentRevision = intOrNull(body.currentRevision);
  if (currentRevision === null) return null;
  return {
    code: "revision_conflict",
    error: str(body.error, error.detail),
    currentRevision,
  };
}

// ------------------------------------------------------------------- endpoints

export function mediaAssets(
  params: MediaAssetsQuery = {},
  opts?: RequestOpts,
): Promise<MediaAssetListResponse> {
  const q = new URLSearchParams();
  if (params.q && params.q.trim() !== "") q.set("q", params.q.trim());
  if (params.category !== undefined && params.category !== "" && params.category !== "all") {
    q.set("category", String(params.category));
  }
  if (params.kind) q.set("kind", params.kind);
  if (params.conf && params.conf !== "all") q.set("conf", params.conf);
  if (params.tag && params.tag.trim() !== "") q.set("tag", params.tag.trim());
  if (params.includeArchived) q.set("includeArchived", "true");
  if (params.sort) q.set("sort", params.sort);
  if (params.cursor) q.set("cursor", params.cursor);
  if (params.limit !== undefined) q.set("limit", String(params.limit));

  const qs = q.toString();
  const path = `/media/assets${qs ? `?${qs}` : ""}`;

  return credentialedRequest(path, { cache: "no-store" }, opts).then(raw => {
    const page = asRaw(raw);
    const categories = Array.isArray(page.categories)
      ? page.categories.map(mapCategory).filter((c): c is MediaCategory => c !== null)
      : [];
    const items = Array.isArray(page.items)
      ? page.items.map(mapAsset).filter((a): a is MediaAsset => a !== null)
      : [];
    const tags = Array.isArray(page.tags)
      ? page.tags.filter((t): t is string => typeof t === "string" && t !== "")
      : [];
    return {
      configured: page.configured === true,
      categories,
      items,
      nextCursor: strOrNull(page.nextCursor),
      tags,
      limits: mapLimits(page.limits),
    };
  });
}

export function uploadMediaAsset(
  input: MediaAssetUploadInput,
  opts?: MediaUploadOpts,
): Promise<MediaAsset> {
  const path = "/media/assets";
  const form = new FormData();
  form.append("file", input.file);
  form.append("title", input.title.trim());
  if (input.categoryId !== undefined && input.categoryId !== null) {
    form.append("categoryId", String(input.categoryId));
  }
  if (input.description && input.description.trim() !== "") {
    form.append("description", input.description.trim());
  }
  if (input.tags && input.tags.length > 0) {
    form.append("tags", JSON.stringify(input.tags));
  }
  if (input.conf && input.conf.trim() !== "") {
    form.append("conf", input.conf.trim());
  }
  if (input.width !== undefined && input.width !== null && input.width > 0) {
    form.append("width", String(Math.round(input.width)));
  }
  if (input.height !== undefined && input.height !== null && input.height > 0) {
    form.append("height", String(Math.round(input.height)));
  }
  if (input.durationMs !== undefined && input.durationMs !== null && input.durationMs >= 0) {
    form.append("durationMs", String(Math.round(input.durationMs)));
  }
  if (input.allowDuplicate) {
    form.append("allowDuplicate", "true");
  }

  return new Promise<MediaAsset>((resolve, reject) => {
    if (opts?.signal?.aborted) {
      reject(new DOMException("Upload aborted", "AbortError"));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    // Mandatory non-safelisted header so browsers run a CORS preflight before sending cookies.
    xhr.setRequestHeader("X-CCS-Media-Upload", "1");

    const onAbort = () => {
      xhr.abort();
    };
    opts?.signal?.addEventListener("abort", onAbort, { once: true });

    const cleanup = () => {
      opts?.signal?.removeEventListener("abort", onAbort);
    };

    xhr.upload.onprogress = event => {
      if (!opts?.onProgress) return;
      if (event.lengthComputable && event.total > 0) {
        opts.onProgress(Math.min(1, event.loaded / event.total), event.loaded, event.total);
      }
    };

    xhr.onload = () => {
      cleanup();
      const text = xhr.responseText ?? "";
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(text) as unknown;
          resolve(mapAssetOrThrow(parsed, path));
        } catch {
          reject(new ApiError(xhr.status, path, `expected JSON, got: ${text.slice(0, 120)}`));
        }
        return;
      }
      reject(
        new ApiError(
          xhr.status,
          path,
          errorDetail(text) || xhr.statusText || "Upload failed.",
          errorBody(text),
        ),
      );
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error("Upload failed. Check your connection and try again."));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new DOMException("Upload aborted", "AbortError"));
    };

    xhr.send(form);
  });
}

export function updateMediaAsset(
  id: number,
  changes: MediaAssetPatchInput,
  opts?: RequestOpts,
): Promise<MediaAsset> {
  const path = `/media/assets/${id}`;
  return credentialedRequest(path, { method: "PATCH", body: changes }, opts).then(raw =>
    mapAssetOrThrow(raw, path),
  );
}

export function archiveMediaAsset(id: number, opts?: RequestOpts): Promise<MediaAsset> {
  const path = `/media/assets/${id}/archive`;
  return credentialedRequest(path, { method: "POST" }, opts).then(raw =>
    mapAssetOrThrow(raw, path),
  );
}

export function unarchiveMediaAsset(id: number, opts?: RequestOpts): Promise<MediaAsset> {
  const path = `/media/assets/${id}/unarchive`;
  return credentialedRequest(path, { method: "POST" }, opts).then(raw =>
    mapAssetOrThrow(raw, path),
  );
}

export function deleteMediaAsset(id: number, opts?: RequestOpts): Promise<void> {
  return credentialedRequest(`/media/assets/${id}`, { method: "DELETE" }, opts).then(() => undefined);
}

export function mediaCategories(opts?: RequestOpts): Promise<MediaCategory[]> {
  return credentialedRequest("/media/categories", { cache: "no-store" }, opts).then(raw =>
    Array.isArray(raw)
      ? raw.map(mapCategory).filter((c): c is MediaCategory => c !== null)
      : [],
  );
}

export function createMediaCategory(name: string, opts?: RequestOpts): Promise<MediaCategory> {
  const path = "/media/categories";
  return credentialedRequest(path, { method: "POST", body: { name: name.trim() } }, opts).then(raw => {
    const mapped = mapCategory(raw);
    if (!mapped) throw new ApiError(500, path, "Unexpected category payload from server.");
    return mapped;
  });
}

export function renameMediaCategory(
  id: number,
  name: string,
  opts?: RequestOpts,
): Promise<MediaCategory> {
  const path = `/media/categories/${id}`;
  return credentialedRequest(path, { method: "PATCH", body: { name: name.trim() } }, opts).then(raw => {
    const mapped = mapCategory(raw);
    if (!mapped) throw new ApiError(500, path, "Unexpected category payload from server.");
    return mapped;
  });
}

export function reorderMediaCategories(
  ids: readonly number[],
  opts?: RequestOpts,
): Promise<MediaCategory[]> {
  return credentialedRequest("/media/categories/order", { method: "PUT", body: { ids } }, opts).then(raw =>
    Array.isArray(raw)
      ? raw.map(mapCategory).filter((c): c is MediaCategory => c !== null)
      : [],
  );
}

export function deleteMediaCategory(
  id: number,
  reassignToCategoryId?: number | null,
  opts?: RequestOpts,
): Promise<void> {
  const init =
    reassignToCategoryId === undefined
      ? { method: "DELETE" }
      : { method: "DELETE", body: { reassignToCategoryId } };
  return credentialedRequest(`/media/categories/${id}`, init, opts).then(() => undefined);
}

export function mediaTeamLogos(
  params: TeamLogosQuery = {},
  opts?: RequestOpts,
): Promise<TeamLogosResponse> {
  const q = new URLSearchParams();
  if (params.conf && params.conf !== "all") q.set("conf", params.conf);
  if (params.q && params.q.trim() !== "") q.set("q", params.q.trim());
  if (params.includeMissing) q.set("includeMissing", "true");
  const qs = q.toString();

  return credentialedRequest(`/media/team-logos${qs ? `?${qs}` : ""}`, { cache: "no-store" }, opts).then(raw => {
    const data = asRaw(raw);
    const seasons = Array.isArray(data.seasons)
      ? data.seasons.map(mapTeamLogoSeason).filter((s): s is TeamLogoSeason => s !== null)
      : [];
    const teams = Array.isArray(data.teams)
      ? data.teams.map(mapTeamLogoEntry).filter((t): t is TeamLogoEntry => t !== null)
      : [];
    return { seasons, teams };
  });
}

export const mediaApi = {
  mediaAssets,
  uploadMediaAsset,
  updateMediaAsset,
  archiveMediaAsset,
  unarchiveMediaAsset,
  deleteMediaAsset,
  mediaCategories,
  createMediaCategory,
  renameMediaCategory,
  reorderMediaCategories,
  deleteMediaCategory,
  mediaTeamLogos,
};
