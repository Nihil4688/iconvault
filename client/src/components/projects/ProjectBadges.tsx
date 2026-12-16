// The visibility and type badges, each with its own colour so they can be told apart at a glance (Private blue, Organization violet, Public green). The words are always shown too, so colour is never the only signal.
import { Building2, Globe, LayoutGrid, Lock, Type } from "lucide-react";
import type { ProjectDetail } from "../../api/types";
import { cn } from "../../lib/cn";
import Badge from "../ui/Badge";

const TONES = {
  private: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  organization: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  public: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

const VISIBILITY = {
  private: { label: "Private", Icon: Lock },
  organization: { label: "Organization", Icon: Building2 },
  public: { label: "Public", Icon: Globe },
} as const;

export function VisibilityBadge({ visibility }: { visibility: ProjectDetail["visibility"] }) {
  const { label, Icon } = VISIBILITY[visibility];
  return (
    <Badge className={TONES[visibility]} icon={<Icon aria-hidden="true" className="h-3 w-3" />}>
      {label}
    </Badge>
  );
}

// The type of a library as a round pill, in its own colour: "Font" violet, "SVG Sprite" teal.
export function PurposeBadge({ purpose }: { purpose: ProjectDetail["purpose"] }) {
  const isFont = purpose === "font";
  const Icon = isFont ? Type : LayoutGrid;
  return (
    <span className={cn("inline-flex h-5.5 items-center gap-1.25 whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold", isFont ? "bg-font-soft text-font-strong" : "bg-sprite-soft text-sprite-strong")}>
      <Icon aria-hidden="true" className="h-3 w-3" />
      {isFont ? "Font" : "SVG Sprite"}
    </span>
  );
}
