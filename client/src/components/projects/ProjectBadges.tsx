// The visibility and project-type badges, each with its own colour so they can be told apart at a glance (Private blue, Public green, Icon Font indigo, Sprite amber). The words are always shown too, so colour is never the only signal.
import { Globe, Lock, Shapes, Type } from "lucide-react";
import type { ProjectDetail } from "../../api/types";
import Badge from "../ui/Badge";

const TONES = {
  private: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  public: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  font: "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  sprite: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export function VisibilityBadge({ visibility }: { visibility: ProjectDetail["visibility"] }) {
  const isPublic = visibility === "public";
  return (
    <Badge className={isPublic ? TONES.public : TONES.private} icon={isPublic ? <Globe aria-hidden="true" className="h-3 w-3" /> : <Lock aria-hidden="true" className="h-3 w-3" />}>
      {isPublic ? "Public" : "Private"}
    </Badge>
  );
}

export function VisibilityIcon({ visibility }: { visibility: ProjectDetail["visibility"] }) {
  const isPublic = visibility === "public";
  const Icon = isPublic ? Globe : Lock;
  const label = isPublic ? "Public project" : "Private project";
  return (
    <span role="img" aria-label={label} title={label} className="relative z-10 inline-flex h-6 w-6 shrink-0 items-center justify-center text-muted-foreground">
      <Icon aria-hidden="true" className="h-4 w-4" />
    </span>
  );
}

// `long` gives "Icon Font Project" / "Sprite Project" (project page); otherwise "Font" / "Sprite" (cards).
export function PurposeBadge({ purpose, long = false }: { purpose: ProjectDetail["purpose"]; long?: boolean }) {
  const isFont = purpose === "font";
  const Icon = isFont ? Type : Shapes;
  const label = isFont ? (long ? "Icon Font Project" : "Font") : long ? "Sprite Project" : "Sprite";
  return (
    <Badge className={isFont ? TONES.font : TONES.sprite} icon={<Icon aria-hidden="true" className="h-3 w-3" />}>
      {label}
    </Badge>
  );
}
