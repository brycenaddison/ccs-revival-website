import { CONTENT_ROLE, PRODUCTION_ROLE, SITE_ADMIN_ROLE } from "@/lib/api";

/** Site roles permitted to browse, upload, and organize the Media Library. */
export const MEDIA_STAFF_ROLES = [SITE_ADMIN_ROLE, PRODUCTION_ROLE, CONTENT_ROLE] as const;

export function hasMediaStaffRole(hasRole: (...roles: string[]) => boolean): boolean {
  return hasRole(...MEDIA_STAFF_ROLES);
}
