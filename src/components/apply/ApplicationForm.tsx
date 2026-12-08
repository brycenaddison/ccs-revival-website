/**
 * A proposed team's details: name, tag, logo, colors, org, social, experience, and note to staff.
 *
 * One form for both create and replace, because upstream takes one strict seven-key document for
 * both. Rules and Discord ticket confirmations are preserved on save and now live directly in
 * `ApplicationCard`'s submission panel so captains never have to reopen this form just to tick
 * two checkboxes.
 */

import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { ColorField, ErrorLine, TeamStylePreview } from "../admin/adminUi";
import { SettingsRow } from "../settings/SettingsSection";
import { ImageUpload } from "../ImageUpload";
import { queries, queryRoots } from "../../lib/queries";
import { DISCORD_INVITE } from "../../lib/siteLinks";
import {
  createApplication,
  errorMessage,
  hexFromInt,
  intFromHex,
  readApplicationDetails,
  replaceApplication,
  twitterUrl,
  writeApplicationDetails,
  APPLICATION_CODE_MAX,
  APPLICATION_LOGO_MAX,
  APPLICATION_MESSAGE_MAX,
  APPLICATION_NAME_MAX,
  EXPERIENCE_MAX,
  ORGANIZATION_NAME_MAX,
  TWITTER_URL_MAX,
  type TeamApplication,
} from "../../lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";

interface Props {
  conf: string;
  /** The application being edited, or `null` to start one. */
  application?: TeamApplication | null;
  onDone: (message: string) => void;
  onCancel?: () => void;
  /** Reports whether the form has unsaved edits, so callers can guard destructive navigation. */
  onDirtyChange?: (dirty: boolean) => void;
}

export function ApplicationForm({
  conf,
  application = null,
  onDone,
  onCancel,
  onDirtyChange,
}: Props) {
  const qc = useQueryClient();
  const isNew = application === null;
  const formId = useId();

  const initialName = application?.teamName ?? "";
  const initialCode = application?.teamCode ?? "";
  const initialLogo = application?.logo ?? "";
  const initialPrimary = hexFromInt(application?.color ?? null, "#d20708");
  const initialSecondary = hexFromInt(application?.colorSecondary ?? null, "#ffffff");
  const initialMessage = application?.applicantMessage ?? "";

  const existing = application?.applicationMetadata ?? {};
  const seeded = readApplicationDetails(existing);
  const initialOrg = seeded.organizationName ?? "";
  const initialTwitter = seeded.twitter ?? "";
  const initialExperience = seeded.experience ?? "";

  const [name, setName] = useState(initialName);
  const [code, setCode] = useState(initialCode);
  const [logo, setLogo] = useState(initialLogo);
  const [primary, setPrimary] = useState(initialPrimary);
  const [secondary, setSecondary] = useState(initialSecondary);
  const [message, setMessage] = useState(initialMessage);
  const [organization, setOrganization] = useState(initialOrg);
  const [twitter, setTwitter] = useState(initialTwitter);
  const [experience, setExperience] = useState(initialExperience);

  const dirty =
    name !== initialName ||
    code !== initialCode ||
    logo !== initialLogo ||
    primary !== initialPrimary ||
    secondary !== initialSecondary ||
    message !== initialMessage ||
    organization !== initialOrg ||
    twitter !== initialTwitter ||
    experience !== initialExperience;

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => { onDirtyChange?.(false); };
  }, [dirty, onDirtyChange]);

  const trimmedName = name.trim();
  const trimmedCode = code.trim();
  const trimmedLogo = logo.trim();
  const trimmedMessage = message.trim();

  const save = useMutation({
    mutationFn: () => {
      const document = {
        name: trimmedName,
        code: trimmedCode,
        logo: trimmedLogo === "" ? null : trimmedLogo,
        color: intFromHex(primary),
        colorSecondary: intFromHex(secondary),
        // Preserve rulesAcknowledged, ticketOpened, and any unknown future metadata keys.
        applicationMetadata: writeApplicationDetails(existing, {
          organizationName: organization.trim() === "" ? null : organization.trim(),
          twitter: twitterUrl(twitter),
          experience: experience.trim() === "" ? null : experience.trim(),
          rulesAcknowledged: seeded.rulesAcknowledged,
          ticketOpened: seeded.ticketOpened,
        }),
        message: trimmedMessage === "" ? null : trimmedMessage,
      };
      return application === null
        ? createApplication(conf, document)
        : replaceApplication(conf, application.id, document);
    },
    onSuccess: async (result: TeamApplication) => {
      await qc.invalidateQueries({ queryKey: queryRoots.applications });
      onDone(isNew ? `Started ${result.teamName}.` : `Saved ${result.teamName}.`);
    },
  });

  const canSave = trimmedName !== "" && trimmedCode !== "";

  return (
    <form
      className="rounded-lg border border-border bg-bg3 p-4"
      onSubmit={e => {
        e.preventDefault();
        if (canSave && !save.isPending) save.mutate();
      }}
    >
      <SettingsRow
        label="Team name"
        hint={`The full name, as it should appear in the standings. Up to ${APPLICATION_NAME_MAX} characters.`}
      >
        {field => (
          <Input
            {...field}
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={APPLICATION_NAME_MAX}
          />
        )}
      </SettingsRow>

      <SettingsRow
        label="Tag"
        hint={`The short form used on scoreboards and brackets, e.g. "TSM". Up to ${APPLICATION_CODE_MAX} characters, capitalized however you like, and it has to be unique in this league.`}
      >
        {field => (
          <Input
            {...field}
            value={code}
            onChange={e => setCode(e.target.value)}
            maxLength={APPLICATION_CODE_MAX}
            className="font-mono"
          />
        )}
      </SettingsRow>

      <SettingsRow
        label="Logo"
        hint="A square image with transparent background is recommended."
      >
        <ImageUpload
          value={logo}
          onChange={setLogo}
          maxLength={APPLICATION_LOGO_MAX}
          label="Logo"
        />
      </SettingsRow>

      <SettingsRow
        label="Primary color"
        hint="Your team's main color. Required."
      >
        <ColorField
          id={`${formId}-primary-color`}
          label="Primary color"
          value={primary}
          onChange={setPrimary}
        />
      </SettingsRow>

      <SettingsRow
        label="Secondary color"
        hint="Your team's accent color. Required."
      >
        <ColorField
          id={`${formId}-secondary-color`}
          label="Secondary color"
          value={secondary}
          onChange={setSecondary}
        />
      </SettingsRow>

      <SettingsRow
        label="Preview"
        hint="How the pair reads on your badge and across a team card. Updates as you type."
      >
        <TeamStylePreview
          name={name}
          code={code}
          logo={logo}
          primary={primary}
          secondary={secondary}
        />
      </SettingsRow>

      <SettingsRow
        label="Organization"
        hint="The org behind the team, if there is one."
      >
        {field => (
          <Input
            {...field}
            value={organization}
            onChange={e => setOrganization(e.target.value)}
            maxLength={ORGANIZATION_NAME_MAX}
          />
        )}
      </SettingsRow>

      <SettingsRow
        label="Twitter / X"
        hint="A link or a handle. Optional, and it's for the league to find you, not a requirement to have one."
      >
        {field => (
          <>
            <Input
              {...field}
              value={twitter}
              onChange={e => setTwitter(e.target.value)}
              maxLength={TWITTER_URL_MAX}
              placeholder="@yourteam"
            />
            {twitterUrl(twitter) !== null && twitterUrl(twitter) !== twitter.trim() && (
              <p className="mt-1.5 font-mono text-xs text-text-dim">
                Saved as {twitterUrl(twitter)}
              </p>
            )}
          </>
        )}
      </SettingsRow>

      <SettingsRow
        label="Experience and accomplishments"
        hint="Other leagues you've played, placements, how long the org has been around, etc. Optional."
      >
        {field => (
          <Textarea
            {...field}
            value={experience}
            onChange={e => setExperience(e.target.value)}
            maxLength={EXPERIENCE_MAX}
            rows={6}
          />
        )}
      </SettingsRow>

      <SettingsRow
        label="Note for the league staff"
        hint="Anything staff should know while reviewing. Optional."
      >
        {field => (
          <Textarea
            {...field}
            value={message}
            onChange={e => setMessage(e.target.value)}
            maxLength={APPLICATION_MESSAGE_MAX}
            rows={3}
          />
        )}
      </SettingsRow>

      <div className="flex gap-2">
        <Button type="submit" disabled={!canSave || save.isPending}>
          {isNew ? <Plus size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
          {save.isPending ? "Saving…" : isNew ? "Start my application" : "Save details"}
        </Button>
        {onCancel && (
          <Button variant="outline" type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {isNew && (
        <p className="mt-2 text-xs text-text-dim">
          Nothing is sent to the league until you submit it. You can build your roster and confirm
          the rules next.
        </p>
      )}

      <ErrorLine message={save.isError ? errorMessage(save.error) : null} />
    </form>
  );
}

/**
 * The rules confirmation, pointed at the league's rulebook.
 * Accepts an explicit `rulebookUrl` when already loaded (such as from `/applications/mine`),
 * otherwise reads it from the warm `openApplicationSeasons` query.
 */
export function RulesAcknowledgement({
  conf,
  rulebookUrl,
  checked,
  disabled,
  onChange,
}: {
  conf: string;
  rulebookUrl?: string | null;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { data: seasons, isPending } = useQuery({
    ...queries.openApplicationSeasons(),
    enabled: rulebookUrl === undefined,
  });
  const resolved =
    rulebookUrl !== undefined
      ? rulebookUrl
      : (seasons?.find(season => season.conf === conf)?.rulebookUrl ?? null);

  return (
    <div>
      <label className="flex cursor-pointer items-start gap-2.5 text-sm text-text">
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={v => onChange(v === true)}
          className="mt-0.5 shrink-0"
        />
        <span>
          I have read all{" "}
          {resolved === null ? (
            <>CCS rules and procedures</>
          ) : (
            <a
              href={resolved}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand no-underline hover:text-text-bright"
            >
              CCS rules and procedures
            </a>
          )}{" "}
          and acknowledge that failure to follow the rules can result in punishment.
        </span>
      </label>
      {resolved === null && (rulebookUrl !== undefined || !isPending) && (
        <p className="mt-1.5 text-xs text-text-dim">
          This league hasn&apos;t linked a rulebook yet. Ask staff on Discord for a copy before you
          confirm.
        </p>
      )}
    </div>
  );
}

/**
 * The Discord ticket confirmation.
 */
export function TicketAcknowledgement({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-text">
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={v => onChange(v === true)}
        className="mt-0.5 shrink-0"
      />
      <span>
        Have you opened a ticket in{" "}
        {DISCORD_INVITE ? (
          <a
            href={DISCORD_INVITE}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand no-underline hover:text-text-bright"
          >
            the Discord
          </a>
        ) : (
          <>the Discord</>
        )}{" "}
        under the <span className="font-mono text-[13px]">#ticket-questions</span> tab? If not,
        please go there and click the team apps button.
      </span>
    </label>
  );
}
