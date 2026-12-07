/**
 * Rehype plugin that turns Obsidian-style blockquotes (`> [!note] Title`, with optional `+`/`-`
 * folding and nested callouts) into semantic callout containers.
 *
 * Runs before `rehype-slug` and `rehypeToc` so headings inside callouts still receive prefixed IDs
 * and appear in the table of contents. Never emits raw HTML.
 */

import type { Element, ElementContent, Root, RootContent } from "hast";
import { resolveCallout } from "./markdownCallouts.ts";

const HEADER_RE = /^\[!([a-zA-Z0-9_-]+)\]([+-])?(?:([ \t]+)|(?=\r?\n|$))/;

function isWhitespaceText(node: ElementContent): boolean {
  return node.type === "text" && /^\s*$/.test(node.value);
}

function hasVisibleContent(nodes: ElementContent[]): boolean {
  return nodes.some(node => node.type !== "text" || node.value.trim() !== "");
}

function trimTitleNodes(nodes: ElementContent[]): ElementContent[] {
  const out = [...nodes];
  while (out.length > 0 && isWhitespaceText(out[0])) out.shift();
  while (out.length > 0 && isWhitespaceText(out[out.length - 1])) out.pop();
  const first = out[0];
  if (first?.type === "text") {
    out[0] = { type: "text", value: first.value.replace(/^[ \t]+/, "") };
  }
  const last = out[out.length - 1];
  if (last?.type === "text") {
    out[out.length - 1] = {
      type: "text",
      value: last.value.replace(/[ \t]+$/, ""),
    };
  }
  return out;
}

function splitFirstLine(nodes: ElementContent[]): {
  titleNodes: ElementContent[];
  bodyNodes: ElementContent[];
} {
  const titleNodes: ElementContent[] = [];
  const bodyNodes: ElementContent[] = [];
  let inBody = false;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (inBody) {
      bodyNodes.push(node);
      continue;
    }
    if (node.type === "element" && node.tagName === "br") {
      inBody = true;
      const next = nodes[i + 1];
      if (next?.type === "text") {
        const stripped = next.value.replace(/^\r?\n/, "");
        if (stripped) bodyNodes.push({ type: "text", value: stripped });
        i++;
      }
      continue;
    }
    if (node.type === "text") {
      const nl = node.value.search(/\r?\n/);
      if (nl >= 0) {
        const before = node.value.slice(0, nl);
        const after = node.value.slice(nl).replace(/^\r?\n/, "");
        if (before) titleNodes.push({ type: "text", value: before });
        if (after) bodyNodes.push({ type: "text", value: after });
        inBody = true;
        continue;
      }
    }
    titleNodes.push(node);
  }

  return { titleNodes: trimTitleNodes(titleNodes), bodyNodes };
}

function transformBlockquote(node: Element): Element {
  const firstIndex = node.children.findIndex(child => !isWhitespaceText(child));
  if (firstIndex < 0) return node;
  const firstBlock = node.children[firstIndex];
  if (firstBlock.type !== "element" || firstBlock.tagName !== "p" || firstBlock.children.length === 0) {
    return node;
  }

  const firstInline = firstBlock.children[0];
  if (firstInline.type !== "text") return node;

  const match = HEADER_RE.exec(firstInline.value);
  if (!match) return node;

  const [, rawType, foldFlag, horizontalSpace] = match;
  const remainder = firstInline.value.slice(match[0].length);
  const restInlines = firstBlock.children.slice(1);

  // Without whitespace or a line break after `[!type][+-]?`, reject trailing inline siblings like `[!note]*text*`.
  if (!horizontalSpace && remainder === "" && restInlines.length > 0) {
    const next = restInlines[0];
    if (!(next.type === "element" && next.tagName === "br")) return node;
  }

  let titleNodes: ElementContent[] = [];
  let bodyInlineNodes: ElementContent[] = [];

  if (!horizontalSpace && /^\r?\n/.test(remainder)) {
    const afterBreak = remainder.replace(/^\r?\n/, "");
    bodyInlineNodes = [
      ...(afterBreak ? [{ type: "text" as const, value: afterBreak }] : []),
      ...restInlines,
    ];
  } else {
    const lineNodes: ElementContent[] = [
      ...(remainder ? [{ type: "text" as const, value: remainder }] : []),
      ...restInlines,
    ];
    const split = splitFirstLine(lineNodes);
    titleNodes = split.titleNodes;
    bodyInlineNodes = split.bodyNodes;
  }

  const resolved = resolveCallout(rawType);
  const finalTitle: ElementContent[] = hasVisibleContent(titleNodes)
    ? titleNodes
    : [{ type: "text", value: resolved.defaultTitle }];

  const bodyBlocks: ElementContent[] = [];
  if (hasVisibleContent(bodyInlineNodes)) {
    bodyBlocks.push({
      type: "element",
      tagName: "p",
      properties: {},
      children: bodyInlineNodes,
    });
  }
  for (const trailing of node.children.slice(firstIndex + 1)) {
    if (!isWhitespaceText(trailing)) bodyBlocks.push(trailing);
  }

  const titleEl: Element = {
    type: "element",
    tagName: foldFlag ? "summary" : "div",
    properties: {
      dataCalloutTitle: "",
      dataCalloutType: resolved.type,
      dataNotTypeset: "",
    },
    children: finalTitle,
  };

  const containerChildren: ElementContent[] = [titleEl];
  if (bodyBlocks.length > 0) {
    containerChildren.push({
      type: "element",
      tagName: "div",
      properties: { dataCalloutBody: "" },
      children: bodyBlocks,
    });
  }

  if (foldFlag) {
    return {
      type: "element",
      tagName: "details",
      properties: {
        dataCallout: "",
        dataCalloutType: resolved.type,
        dataCalloutTone: resolved.tone,
        dataCalloutFold: foldFlag === "+" ? "open" : "closed",
        ...(foldFlag === "+" ? { open: true } : {}),
      },
      children: containerChildren,
    };
  }

  return {
    type: "element",
    tagName: "aside",
    properties: {
      dataCallout: "",
      dataCalloutType: resolved.type,
      dataCalloutTone: resolved.tone,
    },
    children: containerChildren,
  };
}

function visit(parent: Root | Element) {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.type !== "element") continue;
    const next = child.tagName === "blockquote" ? transformBlockquote(child) : child;
    parent.children[i] = next as RootContent & ElementContent;
    visit(next);
  }
}

export function rehypeCallouts() {
  return (tree: Root) => {
    visit(tree);
  };
}
