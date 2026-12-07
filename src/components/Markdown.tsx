/**
 * Editorial Markdown shared by native articles, league Info pages and application notes.
 *
 * These bodies are free text typed in an authenticated editor and rendered publicly, so the safety
 * decisions live here rather than at any call site.
 *
 * **Do not add `rehype-raw`.** react-markdown does not render raw HTML by default, and that default
 * is the XSS boundary for these fields. The default `urlTransform` is also kept, which strips
 * unsafe protocols from links and images inside a body.
 *
 * **Styling is shadcn's typeset, not per-element classes.** `src/typeset.css` styles every element
 * inside a `.typeset` from the theme's tokens and three rhythm variables; the presets in `index.css`
 * set those per kind of body. So this renders plain elements and overrides only what CSS cannot say,
 * plus one thing it says differently: links open in a new tab, images load lazily, and **tables keep
 * the site's own treatment**, full width with a filled bold header row and ruled cells, because
 * typeset's bare table read as loose prose against the cards around it. Typeset's rules sit in the
 * components layer, so the utilities on these overrides win without `!important`.
 *
 * **Headings are linkable.** `rehype-slug` gives each one an ID behind `anchorPrefix`, so a heading
 * called "Root" cannot collide with the app's `#root` or the layout's own IDs. A page that renders
 * several bodies gives each its own prefix. `lib/rehypeToc.ts` then expands the `[TOC]` marker from
 * those IDs. In-page `#` links stay in the tab; every other link opens a new one.
 */

import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import { ChevronRight } from "lucide-react";
import { CALLOUT_ICONS } from "./content/markdown/calloutIcons";
import { resolveCallout, type CalloutType } from "../lib/markdownCallouts";
import { rehypeCallouts } from "../lib/rehypeCallouts";
import { rehypeToc } from "../lib/rehypeToc";

/** Which rhythm a body reads at. See the presets in `index.css`. */
export type TypesetPreset = "article" | "notes";

/** Reserve an exact image title for display sizing; ordinary titles remain tooltips. */
function imageWidth(title: string | undefined): number | undefined {
  const match = /^width=([1-9]\d{0,3})$/.exec(title ?? "");
  return match ? Number(match[1]) : undefined;
}

type CalloutElementProps<T extends "div" | "details" | "summary"> = ComponentPropsWithoutRef<T> & {
  node?: unknown;
  "data-callout"?: string;
  "data-callout-title"?: string;
  "data-callout-type"?: string;
};

function calloutIconFor(rawType: string | undefined) {
  const key = (rawType ?? "note") as CalloutType;
  return CALLOUT_ICONS[key] ?? CALLOUT_ICONS[resolveCallout(rawType ?? "note").type];
}

export function Markdown({ body, preset = "notes", anchorPrefix = "section-" }: {
  body: string; preset?: TypesetPreset; anchorPrefix?: string;
}) {
  return (
    <div className={`typeset typeset-${preset}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeCallouts, [rehypeSlug, { prefix: anchorPrefix }], rehypeToc]}
        components={{
          a: ({ href, children }) => href?.startsWith("#") ? <a href={href}>{children}</a> : (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          img: ({ src, alt, title }) => {
            const width = imageWidth(title);
            return (
              <img
                src={typeof src === "string" ? src : undefined}
                alt={alt ?? ""}
                title={width === undefined ? title : undefined}
                width={width}
                className="h-auto max-w-full"
                loading="lazy"
                decoding="async"
              />
            );
          },
          details: ({ node: _node, children, className, ...props }: CalloutElementProps<"details">) => {
            const isCallout = props["data-callout"] !== undefined;
            return (
              <details {...props} className={isCallout ? `group/callout ${className ?? ""}`.trim() : className}>
                {children}
              </details>
            );
          },
          summary: ({ node: _node, children, ...props }: CalloutElementProps<"summary">) => {
            if (props["data-callout-title"] === undefined) return <summary {...props}>{children}</summary>;
            const Icon = calloutIconFor(props["data-callout-type"]);
            return (
              <summary {...props}>
                <Icon size={16} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{children}</span>
                <ChevronRight
                  size={15}
                  className="shrink-0 transition-transform duration-150 group-open/callout:rotate-90"
                  aria-hidden="true"
                />
              </summary>
            );
          },
          div: ({ node: _node, children, ...props }: CalloutElementProps<"div">) => {
            if (props["data-callout-title"] === undefined) return <div {...props}>{children}</div>;
            const Icon = calloutIconFor(props["data-callout-type"]);
            return (
              <div {...props}>
                <Icon size={16} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{children}</span>
              </div>
            );
          },
          table: ({ children }) => (
            // The wrapper takes typeset's flow margin (`mt-[var(--typeset-flow)]`) so the table keeps the
            // body's rhythm, and scrolls itself when a wide table would otherwise squeeze.
            <div className="mt-[var(--typeset-flow)] overflow-x-auto rounded-lg border border-border">
              <table className="my-0 w-full min-w-[520px] border-collapse text-left text-sm">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-bg3">{children}</thead>,
          tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
          tr: ({ children }) => <tr className="align-top">{children}</tr>,
          th: ({ children }) => (
            <th className="border-b border-r border-border px-3 py-2 font-heading text-xs font-semibold text-text-bright last:border-r-0">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-r border-border border-t-0 px-3 py-2 text-text-secondary last:border-r-0">
              {children}
            </td>
          ),
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}
