import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../lib/authContext";
import { queries } from "../lib/queries";

export interface InvitationSummary {
  hasInvitations: boolean;
  pendingCount: number;
}

/**
 * Summarizes the signed-in profile's invitation inbox for navigation badges and menu entries.
 * `hasInvitations` stays true for answered invitations so players can review past responses.
 */
export function useInvitationSummary(): InvitationSummary {
  const { isAuthenticated, profile } = useAuth();
  const profileId = profile?.id ?? null;
  const { data } = useQuery({
    ...queries.myInvitations(profileId),
    enabled: isAuthenticated && profileId !== null,
  });

  if (!isAuthenticated || !data) {
    return { hasInvitations: false, pendingCount: 0 };
  }

  const pendingCount = data.filter(i => i.status === "pending").length;
  return { hasInvitations: data.length > 0, pendingCount };
}

/** Show the account-menu inbox only when this profile has an invitation, including an answered one. */
export function useHasInvitations(): boolean {
  return useInvitationSummary().hasInvitations;
}
