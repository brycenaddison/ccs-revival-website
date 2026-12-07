/**
 * Dedicated Media Asset Library page (`/media`).
 *
 * Gated to site `admin`, `production`, and `content` roles. Unifies first-party broadcast and
 * editorial assets, current and past season team logos (including unlisted seasons), and
 * Community Dragon League of Legends game assets under one three-tab surface.
 *
 * On desktop (`>= 768px`) the page sizes itself to the remaining viewport height inside
 * `SiteLayout`'s scroller so the title, source tabs, and active filter/search bar stay visible
 * while each tab's results scroll inside a consistent padded `ScrollArea`. Mobile falls back to
 * natural document scrolling so touch gestures never fight nested scroll containers.
 */

import { useLayoutEffect, useRef, useState } from "react";
import { PageShell } from "../components/layout/PageShell";
import { RequireAuth } from "../components/auth/RequireAuth";
import { UnderlineTabs, type UnderlineTab } from "../components/UnderlineTabs";
import { UploadedLibraryTab } from "../components/media/UploadedLibraryTab";
import { TeamLogosBrowser } from "../components/media/TeamLogosBrowser";
import { GameAssetsBrowser } from "../components/media/GameAssetsBrowser";
import { MEDIA_STAFF_ROLES } from "../components/media/mediaAccess";
import { usePageMetadata } from "../components/seo/MetadataProvider";
import { useWindowSize } from "../hooks/useWindowSize";

type SourceTab = "uploaded" | "team-logos" | "game-assets";

const TABS: readonly UnderlineTab<SourceTab>[] = [
  { key: "uploaded", label: "Uploaded Library" },
  { key: "team-logos", label: "Team Logos" },
  { key: "game-assets", label: "Game Assets" },
];

const DESKTOP_MIN_HEIGHT = 440;
const DESKTOP_BOTTOM_RESERVE = 24;

function useViewportFillHeight(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!enabled) {
      setHeight(null);
      return;
    }

    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const available = Math.floor(window.innerHeight - top - DESKTOP_BOTTOM_RESERVE);
      setHeight(Math.max(DESKTOP_MIN_HEIGHT, available));
    };

    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement);

    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, [enabled]);

  return { ref, height };
}

export default function MediaLibrary() {
  usePageMetadata({ title: "Media Library | CCS", noindex: true });
  const isDesktop = useWindowSize() >= 768;
  const [tab, setTab] = useState<SourceTab>("uploaded");
  const { ref, height } = useViewportFillHeight(isDesktop);

  return (
    <PageShell maxWidth="100%">
      <RequireAuth roles={[...MEDIA_STAFF_ROLES]}>
        <div
          ref={ref}
          style={height !== null ? { height } : undefined}
          className="flex min-h-0 flex-col"
        >
          <header className="mb-3 shrink-0">
            <h1 className="font-display text-[22px] text-text-bright">Media Library</h1>
          </header>

          <div className="shrink-0">
            <UnderlineTabs tabs={TABS} selected={tab} onSelect={setTab} />
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            {tab === "uploaded" && <UploadedLibraryTab fillViewport={isDesktop} />}
            {tab === "team-logos" && <TeamLogosBrowser mode="browse" fillViewport={isDesktop} />}
            {tab === "game-assets" && <GameAssetsBrowser mode="browse" fillViewport={isDesktop} />}
          </div>
        </div>
      </RequireAuth>
    </PageShell>
  );
}
