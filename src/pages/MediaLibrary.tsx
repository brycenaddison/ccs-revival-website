/**
 * Dedicated Media Asset Library page (`/media`).
 *
 * Gated to site `admin`, `production`, and `content` roles. Unifies first-party broadcast and
 * editorial assets, current and past season team logos (including unlisted seasons), and
 * Community Dragon League of Legends game assets under one three-tab surface.
 */

import { useState } from "react";
import { PageShell } from "../components/layout/PageShell";
import { RequireAuth } from "../components/auth/RequireAuth";
import { UnderlineTabs, type UnderlineTab } from "../components/UnderlineTabs";
import { UploadedLibraryTab } from "../components/media/UploadedLibraryTab";
import { TeamLogosBrowser } from "../components/media/TeamLogosBrowser";
import { GameAssetsBrowser } from "../components/media/GameAssetsBrowser";
import { MEDIA_STAFF_ROLES } from "../components/media/mediaAccess";
import { usePageMetadata } from "../components/seo/MetadataProvider";

type SourceTab = "uploaded" | "team-logos" | "game-assets";

const TABS: readonly UnderlineTab<SourceTab>[] = [
  { key: "uploaded", label: "Uploaded Library" },
  { key: "team-logos", label: "Team Logos" },
  { key: "game-assets", label: "Game Assets" },
];

export default function MediaLibrary() {
  usePageMetadata({ title: "Media Library | CCS", noindex: true });
  const [tab, setTab] = useState<SourceTab>("uploaded");

  return (
    <PageShell maxWidth="100%">
      <RequireAuth roles={[...MEDIA_STAFF_ROLES]}>
        <div className="space-y-4">
          <header>
            <h1 className="font-display text-[22px] text-text-bright">Media Library</h1>
          </header>

          <UnderlineTabs tabs={TABS} selected={tab} onSelect={setTab} />

          {tab === "uploaded" && <UploadedLibraryTab />}
          {tab === "team-logos" && <TeamLogosBrowser mode="browse" />}
          {tab === "game-assets" && <GameAssetsBrowser mode="browse" />}
        </div>
      </RequireAuth>
    </PageShell>
  );
}
