// One library on the home screen: its type, a Share button and the actions menu, five of its icons, its name with the icon count and last change, and a last line that depends on where the card is. In My libraries that line says who can open it, in Shared and Community who created it; your own libraries in Community also get the Draft / Published switch. The whole card opens the library (a stretched link on the name), and the controls sit above it.
import { Archive, ArchiveRestore, Building2, Check, Copy, Globe, Lock, Pencil, Share2, Trash2, Users } from "lucide-react";
import type { DragEvent } from "react";
import { Link } from "react-router-dom";
import type { ProjectSummary } from "../../api/types";
import aiIconUrl from "../../assets/ai-icon.svg";
import { cn } from "../../lib/cn";
import { formatRelative, pluralize } from "../../lib/format";
import type { LibraryCategory } from "../../lib/libraries";
import ActionMenu, { type MenuAction } from "../ui/ActionMenu";
import HighlightText from "../ui/HighlightText";
import SvgPreview from "../ui/SvgPreview";
import { PurposeBadge } from "./ProjectBadges";

export type ProjectCardActions = {
  onEdit: (project: ProjectSummary) => void;
  onDuplicate: (project: ProjectSummary) => void;
  onShare: (project: ProjectSummary) => void;
  onToggleArchive: (project: ProjectSummary) => void;
  onToggleVisibility: (project: ProjectSummary) => void;
  onDelete: (project: ProjectSummary) => void;
};

// `category` is the part of the screen the card is in. `highlight` marks the search text in the name. `dragHandle` makes the card something you can drag into a group (your own libraries); `dragging` dims it while it is being dragged.
type ProjectCardProps = ProjectCardActions & {
  project: ProjectSummary;
  category: LibraryCategory;
  currentUserId: string;
  highlight?: string;
  dragHandle?: { draggable: boolean; onDragStart: (event: DragEvent) => void; onDragEnd: () => void };
  dragging?: boolean;
};

const STATUS_CHOICES = [
  { draft: true, label: "Draft", Icon: Pencil, on: "bg-draft-soft text-draft-strong" },
  { draft: false, label: "Published", Icon: Check, on: "bg-published text-published-foreground" },
];

function accessOf(project: ProjectSummary) {
  if (project.isArchived) return { Icon: Lock, text: "Only you, until it is published" };
  if (project.visibility === "public") return { Icon: Globe, text: "Public in Community" };
  if (project.visibility === "organization") return { Icon: Building2, text: "Everyone in your organization" };
  if (project.sharedCount) return { Icon: Users, text: `Shared with ${pluralize(project.sharedCount, "person", "people")}` };
  return { Icon: Lock, text: "Only you" };
}

export default function ProjectCard({ project, category, currentUserId, highlight, dragHandle, dragging = false, onEdit, onDuplicate, onShare, onToggleArchive, onToggleVisibility, onDelete }: ProjectCardProps) {
  const mine = project.owner.id === currentUserId;
  const hasSwitch = category === "community" && mine;
  const creator = mine ? "You" : project.owner.displayName;
  const access = accessOf(project);

  const actions: MenuAction[] = [{ label: "Duplicate", icon: <Copy aria-hidden="true" className="h-4 w-4" />, onSelect: () => onDuplicate(project) }];
  // The owner manages their own libraries; admins manage everyone's, so they get this on every card.
  if (project.access.canManage) {
    actions.unshift({ label: "Edit Details", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => onEdit(project) });
    // Who can open a draft is changed once it is published.
    if (!project.isArchived) {
      actions.push(
        project.visibility === "public"
          ? { label: "Make Private", icon: <Lock aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleVisibility(project) }
          : { label: "Make Public", icon: <Globe aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleVisibility(project) },
      );
    }
    actions.push(
      project.isArchived
        ? { label: "Publish", icon: <ArchiveRestore aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleArchive(project) }
        : { label: "Move to Draft", icon: <Archive aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleArchive(project) },
      { label: "Delete", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, onSelect: () => onDelete(project), destructive: true },
    );
  }

  return (
    <li
      {...dragHandle}
      aria-roledescription={dragHandle ? "draggable library" : undefined}
      className={cn(
        "relative flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-card-foreground shadow-sm transition-[box-shadow,opacity] hover:shadow-[0_4px_12px_-2px_rgb(0_0_0/0.12),0_0_0_1px_hsl(var(--input))]",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <PurposeBadge purpose={project.purpose} />
          {project.isArchived && !hasSwitch && <span className="inline-flex h-5.5 items-center rounded-full bg-draft-soft px-2 text-[11.5px] font-semibold text-draft-strong">Draft</span>}
          {project.createdVia === "mcp" && <img src={aiIconUrl} alt="Created with MCP" title="Created with MCP" className="h-4 w-4" />}
        </div>
        <div className="relative z-10 -mr-1 flex shrink-0 items-center">
          {/* A draft opens only for its owner, so it cannot be shared. */}
          {!project.isArchived && (
            <button
              type="button"
              aria-label={`Share ${project.name}`}
              title="Share"
              onClick={() => onShare(project)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              <Share2 aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
          <ActionMenu label={`Actions for ${project.name}`} actions={actions} />
        </div>
      </div>

      {project.sampleIcons.length === 0 ? (
        <div className="flex h-10.5 items-center justify-center rounded-lg border border-dashed border-input text-[13px] text-muted-foreground">Nothing added yet</div>
      ) : (
        <div aria-hidden="true" className="grid grid-cols-5 gap-1 rounded-lg bg-muted p-1.25">
          {project.sampleIcons.slice(0, 5).map((icon) => (
            <div key={icon.id} className="flex h-8 items-center justify-center rounded-md border border-border bg-card">
              <SvgPreview svg={icon.svg} size={18} color="currentColor" center />
            </div>
          ))}
        </div>
      )}

      <div className="min-w-0">
        <h4 title={project.name} className="truncate text-sm font-semibold tracking-[-0.005em]">
          <Link to={`/projects/${project.id}`} draggable={dragHandle ? false : undefined} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring">
            <HighlightText text={project.name} query={highlight} />
          </Link>
        </h4>
        {/* The description in place of the icon count. An empty one keeps its line, so cards in a row stay the same height. */}
        <p title={project.description.trim() || undefined} className={cn("truncate text-xs text-muted-foreground", !project.description.trim() && "opacity-60")}>
          {project.description.trim() ? <HighlightText text={project.description.trim()} query={highlight} /> : "No description"}
        </p>
        <p className="text-[11.5px] text-muted-foreground">Updated {formatRelative(project.updatedAt)}</p>
      </div>

      {/* Who can open it (own libraries) or who made it (other people's). */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {category === "mine" ? (
          <p className="flex min-w-0 flex-1 items-center gap-1.5">
            <access.Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{access.text}</span>
          </p>
        ) : (
          <p className="flex min-w-0 flex-1 items-center gap-1.5">
            <span aria-hidden="true" className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-[10px] font-semibold text-foreground dark:bg-zinc-700">
              {creator.charAt(0).toUpperCase()}
            </span>
            <span className="truncate">
              Created by <span className="font-medium text-foreground">{creator}</span>
            </span>
          </p>
        )}
      </div>

      {hasSwitch && (
        <div role="group" aria-label={`Status of ${project.name}`} className="relative z-10 flex gap-0.5 rounded-lg border border-border bg-muted p-0.5">
          {STATUS_CHOICES.map(({ draft, label, Icon, on }) => {
            const selected = project.isArchived === draft;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  if (!selected) onToggleArchive(project);
                }}
                className={cn("flex h-6.5 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring", selected ? on : "text-muted-foreground hover:text-foreground")}
              >
                <Icon aria-hidden="true" className="h-3.25 w-3.25" />
                {label}
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
}
