import {
  Bug,
  Check,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  Flame,
  Info,
  List,
  Pencil,
  Quote,
  TriangleAlert,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { CalloutType } from "@/lib/markdownCallouts";

/** Shared icon map for rendered callouts (`Markdown.tsx`) and the editor's `CalloutPicker`. */
export const CALLOUT_ICONS: Record<CalloutType, LucideIcon> = {
  note: Pencil,
  abstract: ClipboardList,
  info: Info,
  todo: CircleCheck,
  tip: Flame,
  success: Check,
  question: CircleHelp,
  warning: TriangleAlert,
  failure: X,
  danger: Zap,
  bug: Bug,
  example: List,
  quote: Quote,
};
