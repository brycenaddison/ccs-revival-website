/**
 * Assigning site roles and league grants through the user directory under `/admin/users`.
 *
 * Search-then-select rather than a table of everyone: the directory is every profile that has ever
 * signed in with Discord, and the question this page answers is always about one person. Profiles
 * without Discord accounts stay absent because nobody could sign in to use their authority.
 *
 * Both role and scope writes have set semantics. The checkboxes therefore keep complete drafts,
 * and the whole admin-user query root is invalidated after a save: the search row and detail panel
 * both show authority, so patching only one would leave them disagreeing. Site `admin` is the sole
 * exception to editing — it remains SQL-only and the API preserves it on every assignable-role save.
 */

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { LABEL_CLASS } from "../stats/FilterBar";
import { toast } from "sonner";
import { PlayerLink } from "../profile/PlayerLink";
import { PlayerAvatar } from "../players/PlayerIdentity";
import {
  ErrorLine,
  stateNote,
} from "./adminUi";
import { useDebounced } from "../../hooks/useDebounced";
import { queries, queryRoots } from "../../lib/queries";
import {
  ASSIGNABLE_SITE_ROLES,
  errorMessage,
  isAssignableSiteRole,
  LEAGUE_ADMIN_SCOPE,
  LEAGUE_SCOPES,
  revokeLeague,
  setLeagueScopes,
  setSiteRoles,
  type AssignableSiteRole,
  type DirectoryUser,
  type LeagueGrant,
  type LeagueScope,
} from "../../lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** Small enough that the pager is rarely needed, large enough that a name search lands in one page. */
const PAGE_SIZE = 25;

export function RolesSection() {
  const [term, setTerm] = useState("");
  const q = useDebounced(term);
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // A new term re-pages from the start; leaving the offset would answer a two-hit search with an
  // empty page three.
  useEffect(() => setOffset(0), [q]);

  const page = useQuery(queries.adminUsers(q, PAGE_SIZE, offset));
  const selected = useQuery(queries.adminUser(selectedId));

  const rows = page.data?.users ?? [];
  const total = page.data?.total ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Label className="mb-1" htmlFor="admin-user-search">
          Find someone
        </Label>
        <div className="relative">
          <Search
            size={15}
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-dim pointer-events-none"
          />
          <Input
            id="admin-user-search"
            value={term}
            onChange={e => setTerm(e.target.value)}
            placeholder="Name, Discord handle, or paste a Discord ID"
            className="pl-9"
          />
        </div>
        <p className="text-text-dim text-xs mt-1.5">
          Only profiles with a Discord account appear here — a grant on one without could never be
          used, because nobody can sign in as it.
        </p>
      </div>

      {page.isError ? (
        <ErrorLine message={`Couldn't load the directory: ${errorMessage(page.error)}`} />
      ) : rows.length === 0 ? (
        <p className="text-text-dim">{page.isPending ? "Searching…" : "Nobody matches that."}</p>
      ) : (
        <>
          <div className="bg-bg3 border border-border rounded-lg overflow-hidden">
            {rows.map(user => (
              <UserRow
                key={user.profileId}
                user={user}
                selected={user.profileId === selectedId}
                onSelect={() => setSelectedId(user.profileId === selectedId ? null : user.profileId)}
              />
            ))}
          </div>
          <Pager total={total} offset={offset} shown={rows.length} onOffset={setOffset} />
        </>
      )}

      {selectedId !== null && (
        <div className="border-t border-border pt-5">
          {selected.isPending ? (
            <p className="text-text-dim">Loading…</p>
          ) : selected.isError ? (
            <ErrorLine message={errorMessage(selected.error)} />
          ) : selected.data ? (
            <UserDetail user={selected.data} />
          ) : (
            <p className="text-text-dim">That profile no longer exists.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------- the list

function UserRow({
  user,
  selected,
  onSelect,
}: {
  user: DirectoryUser;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full flex items-center gap-3 text-left px-3 py-2.5 border-b border-border last:border-b-0 cursor-pointer border-l-[3px] ${
        selected ? "bg-bg-input border-l-brand" : "bg-transparent border-l-transparent"
      }`}
    >
      {/* Never null upstream: with no hash it resolves to the Discord default for the snowflake. */}
      <PlayerAvatar src={user.avatar} size="medium" />
      <span className="min-w-0 flex-1">
        <span className="block text-text-bright text-sm truncate">
          {user.name ?? `Profile ${user.profileId}`}
        </span>
        <span className="block text-text-dim text-xs truncate">
          {user.handle ? `@${user.handle}` : "handle not captured yet"} · #{user.profileId}
        </span>
      </span>
      <span className="flex flex-wrap justify-end gap-1 shrink-0 max-w-[45%]">
        {user.roles.map(role => (
          <Badge key={role}>{role}</Badge>
        ))}
        {confsOf(user.leagues).map(conf => (
          <Badge key={conf} variant="muted">
            {conf}
          </Badge>
        ))}
      </span>
    </button>
  );
}

function Pager({
  total,
  offset,
  shown,
  onOffset,
}: {
  total: number;
  offset: number;
  shown: number;
  onOffset: (next: number) => void;
}) {
  if (total <= PAGE_SIZE) return null;

  return (
    <div className="flex items-center justify-between">
      <span className="text-text-dim text-xs">
        {offset + 1}–{offset + shown} of {total}
      </span>
      <span className="flex gap-2">
        <Button
          variant="outline"
          type="button"
          disabled={offset === 0}
          onClick={() => onOffset(Math.max(0, offset - PAGE_SIZE))}
        >
          <ChevronLeft size={15} aria-hidden="true" />
          Prev
        </Button>
        <Button
          variant="outline"
          type="button"
          disabled={offset + shown >= total}
          onClick={() => onOffset(offset + PAGE_SIZE)}
        >
          Next
          <ChevronRight size={15} aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

// ----------------------------------------------------------------- the detail

/** The confs a grant list touches, in a stable order. One conf can hold several scopes. */
function confsOf(grants: LeagueGrant[]): string[] {
  return [...new Set(grants.map(g => g.conf))].sort();
}

/** Grants regrouped the way the editor shows them: one row per conf, carrying its scopes. */
function byConf(grants: LeagueGrant[]): { conf: string; name: string; scopes: LeagueScope[] }[] {
  const rows = new Map<string, { conf: string; name: string; scopes: LeagueScope[] }>();
  for (const g of grants) {
    const row = rows.get(g.conf) ?? { conf: g.conf, name: g.name, scopes: [] };
    if (!row.scopes.includes(g.scope)) row.scopes.push(g.scope);
    rows.set(g.conf, row);
  }
  return [...rows.values()].sort((a, b) => a.conf.localeCompare(b.conf));
}

function UserDetail({ user }: { user: DirectoryUser }) {
  const qc = useQueryClient();
  const leagues = useQuery(queries.adminLeagues());
  const [addConf, setAddConf] = useState("");
  const [addScopes, setAddScopes] = useState<LeagueScope[]>([]);

  const grants = useMemo(() => byConf(user.leagues), [user.leagues]);
  const held = useMemo(() => new Set(grants.map(g => g.conf)), [grants]);

  /*
   * `GET /admin/leagues`, not the public tournament list, because a league is most likely to need
   * its admins **before** it is public: an unlisted season is exactly the one somebody is being given
   * authority over so they can open intake and review applications on it. Reading the listed-only
   * list here meant the leagues that needed a grant were the ones the picker could not offer.
   *
   * The write agrees: `PUT /admin/users/:profileId/leagues/:conf` guards with plain `requireConf`,
   * which validates against the whole `tournaments` table rather than the visible slice — so an
   * unlisted conf was always grantable and only this picker said otherwise. Anything that conf list
   * does not know is still the documented plain-text 400.
   */
  const tournaments = leagues.data ?? [];
  const grantable = tournaments.filter(t => !held.has(t.conf));

  // Both the row in the list and this panel read grants, from two different queries. Awaited so the
  // row's controls stay disabled until the refetch lands, rather than re-enabling against the
  // pre-write state for a frame.
  const done = async (message: string) => {
    await qc.invalidateQueries({ queryKey: queryRoots.adminUsers });
    toast.success(message);
  };

  const save = useMutation({
    mutationFn: (v: { conf: string; scopes: LeagueScope[] }) =>
      setLeagueScopes(user.profileId, v.conf, v.scopes),
    onSuccess: (_grants, v) =>
      done(v.scopes.length === 0 ? `Revoked ${v.conf}.` : `Updated ${v.conf}.`),
  });

  const saveSiteRoles = useMutation({
    mutationFn: (roles: AssignableSiteRole[]) => setSiteRoles(user.profileId, roles),
    onSuccess: () => done("Updated site roles."),
  });

  const revoke = useMutation({
    mutationFn: (conf: string) => revokeLeague(user.profileId, conf),
    onSuccess: (_grants, conf) => done(`Revoked every ${conf} scope.`),
  });

  const busy = saveSiteRoles.isPending || save.isPending || revoke.isPending;
  const failure = saveSiteRoles.error ?? save.error ?? revoke.error;

  return (
    <div>
      <div className="flex items-center gap-3 mb-5">
        <PlayerAvatar src={user.avatar} size="large" />
        <div className="min-w-0">
          <h3 className="font-display text-lg text-text-bright truncate">
            <PlayerLink profileId={user.profileId} className="text-text-bright no-underline hover:text-brand">{user.name ?? `Profile ${user.profileId}`}</PlayerLink>
          </h3>
          <p className="text-text-dim text-xs truncate">
            {user.handle ? `@${user.handle} · ` : ""}Discord {user.snowflake} · profile{" "}
            {user.profileId}
          </p>
          <p className="text-text-dim text-xs">
            {user.accounts} Riot {user.accounts === 1 ? "account" : "accounts"} linked ·{" "}
            {user.lastLogin ? `last signed in ${formatDate(user.lastLogin)}` : "never signed in"}
          </p>
        </div>
      </div>

      <SiteRolesEditor
        key={user.roles.join(",")}
        roles={user.roles}
        busy={busy}
        onSave={roles => saveSiteRoles.mutate(roles)}
      />

      <h3 className={LABEL_CLASS}>League grants</h3>
      {grants.length === 0 ? (
        <p className="text-text-dim text-sm mb-4">No leagues yet.</p>
      ) : (
        <div className="flex flex-col gap-3 mb-4">
          {grants.map(row => (
            <GrantRow
              // Keyed on the server's answer, so a save resets the draft to what was stored rather
              // than leaving the checkboxes showing what was asked for.
              key={`${row.conf}:${[...row.scopes].sort().join(",")}`}
              conf={row.conf}
              name={row.name}
              held={row.scopes}
              busy={busy}
              onSave={scopes => save.mutate({ conf: row.conf, scopes })}
              onRevoke={() => revoke.mutate(row.conf)}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 bg-bg3 border border-border rounded-lg p-3">
        <div className="min-w-[200px] flex-1">
          <Label className="mb-1" htmlFor="admin-grant-conf">
            Add a league
          </Label>
          <NativeSelect
            id="admin-grant-conf"
            value={addConf}
            onChange={e => setAddConf(e.target.value)}
            disabled={grantable.length === 0}
          >
            <NativeSelectOption value="">
              {leagues.isPending ? "Loading leagues…" : "Choose a league…"}
            </NativeSelectOption>
            {/* The lifecycle note is what makes an unlisted season pickable *safely*: several drafts
                can share a name with the running season, and "hidden" is the only thing on the row
                that tells them apart. */}
            {grantable.map(t => (
              <NativeSelectOption key={t.conf} value={t.conf}>
                {t.name} ({t.conf}){stateNote(t)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div>
          <span className={LABEL_CLASS}>Scopes</span>
          <ScopePicker value={addScopes} onChange={setAddScopes} disabled={busy} />
        </div>
        <Button
          size="sm"
          type="button"
          disabled={addConf === "" || addScopes.length === 0 || busy}
          onClick={() => {
            save.mutate({ conf: addConf, scopes: addScopes });
            setAddConf("");
            setAddScopes([]);
          }}
          className="self-start"
        >
          <Plus size={14} aria-hidden="true" />
          Add grant
        </Button>
      </div>
      {grantable.length === 0 && tournaments.length > 0 && (
        <p className="text-text-dim text-xs mt-1.5">They already hold a grant in every league.</p>
      )}
      {/* Its own line rather than folded into the mutation's `ErrorLine` below: this one says the
          picker is empty because the list never arrived, which is a different problem from a save
          that was refused, and the two can be on screen at once. */}
      {leagues.isError && (
        <ErrorLine message={`Couldn't load the leagues: ${errorMessage(leagues.error)}`} />
      )}

      <ErrorLine message={failure ? errorMessage(failure) : null} />
    </div>
  );
}

function SiteRolesEditor({
  roles,
  busy,
  onSave,
}: {
  roles: string[];
  busy: boolean;
  onSave: (roles: AssignableSiteRole[]) => void;
}) {
  const held = ASSIGNABLE_SITE_ROLES.filter(role => roles.includes(role));
  const locked = roles.filter(role => !isAssignableSiteRole(role));
  const [draft, setDraft] = useState<AssignableSiteRole[]>(held);

  const dirty = draft.length !== held.length || draft.some(role => !held.includes(role));
  const toggle = (role: AssignableSiteRole) =>
    setDraft(previous =>
      previous.includes(role) ? previous.filter(item => item !== role) : [...previous, role],
    );

  return (
    <div className="mb-6">
      <h3 className={LABEL_CLASS}>Site roles</h3>
      <div className="bg-bg3 border border-border rounded-lg p-3">
        {locked.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {locked.map(role => <Badge key={role}>{role}</Badge>)}
          </div>
        )}
        <div className="flex flex-col gap-2 mb-3">
          {ASSIGNABLE_SITE_ROLES.map(role => (
            <label key={role} className="flex items-center gap-2 text-sm text-text cursor-pointer">
              <Checkbox
                checked={draft.includes(role)}
                disabled={busy}
                onCheckedChange={() => toggle(role)}
              />
              <span>
                <span className="text-text-bright">{role}</span>
                <span className="text-text-dim">
                  {role === "content"
                    ? ": articles, drafts, and media library"
                    : role === "production"
                      ? ": media library, unlisted team logos, and upcoming/live match codes and draft rooms"
                      : ": reserved viewer role"}
                </span>
              </span>
            </label>
          ))}
        </div>
        <p className="text-text-dim text-xs mb-3">
          Admin is database-managed and cannot be changed here. Saving replaces only the assignable
          roles above and preserves any existing admin role.
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            type="button"
            disabled={!dirty || busy}
            onClick={() => onSave(draft)}
          >
            {dirty ? "Save roles" : "Saved"}
          </Button>
          {dirty && (
            <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => setDraft(held)}>
              Reset
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** `2026-07-30T12:00:00.000Z` → `30 Jul 2026`. Falls back to the raw string if it won't parse. */
function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function ScopePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: LeagueScope[];
  onChange: (scopes: LeagueScope[]) => void;
  disabled?: boolean;
}) {
  const toggle = (scope: LeagueScope) => {
    if (scope === LEAGUE_ADMIN_SCOPE) {
      onChange(value.includes(scope) ? value.filter(item => item !== scope) : [scope]);
      return;
    }

    // A granular scope replaces full admin; full admin already satisfies it and storing both would
    // only create a redundant row with a separate grant timestamp upstream.
    const granular = value.filter(item => item !== LEAGUE_ADMIN_SCOPE);
    onChange(
      granular.includes(scope)
        ? granular.filter(item => item !== scope)
        : [...granular, scope],
    );
  };
  const impliedByAdmin = value.includes(LEAGUE_ADMIN_SCOPE);

  return (
    <>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {LEAGUE_SCOPES.map(scope => (
          <label
            key={scope}
            className={`flex items-center gap-2 text-sm ${
              disabled ? "cursor-not-allowed" : "cursor-pointer"
            } ${scope !== LEAGUE_ADMIN_SCOPE && impliedByAdmin ? "text-text-dim" : "text-text"}`}
          >
            <Checkbox
              checked={value.includes(scope)}
              disabled={disabled}
              onCheckedChange={() => toggle(scope)}
            />
            {scope}
          </label>
        ))}
      </div>
      <p className="text-text-dim text-xs mt-2">
        {impliedByAdmin
          ? "Admin already implies schedule and roster in this league."
          : "Schedule manages match times, codes, and drafts; roster manages teams and Discord setup. Broadcast production access is granted under Site roles above."}
      </p>
    </>
  );
}

function GrantRow({
  conf,
  name,
  held,
  busy,
  onSave,
  onRevoke,
}: {
  conf: string;
  name: string;
  held: LeagueScope[];
  busy: boolean;
  onSave: (scopes: LeagueScope[]) => void;
  onRevoke: () => void;
}) {
  const [draft, setDraft] = useState<LeagueScope[]>(held);

  const dirty =
    draft.length !== held.length || draft.some(s => !held.includes(s));

  return (
    <div className="bg-bg3 border border-border rounded-lg p-3">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-text-bright text-sm truncate">{name}</span>
        <span className="font-mono text-xs text-text-dim shrink-0">{conf}</span>
      </div>

      <div className="mb-3">
        <ScopePicker value={draft} onChange={setDraft} disabled={busy} />
      </div>

      <div className="flex gap-2">
        <Button
          size="sm"
          type="button"
          disabled={!dirty || busy}
          onClick={() => onSave(draft)}
        >
          {dirty ? "Save scopes" : "Saved"}
        </Button>
        {dirty && (
          <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => setDraft(held)}>
            Reset
          </Button>
        )}
        <Button variant="destructive" size="sm" type="button" disabled={busy} onClick={onRevoke}>
          <Trash2 size={14} aria-hidden="true" />
          Revoke
        </Button>
      </div>
    </div>
  );
}
