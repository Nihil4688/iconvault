// Top of a project, in one bar: where you are (a Home / library breadcrumb, placed in the top bar), the project's name with its type and visibility (each in its own colour), the sections as a pill menu (Icons, Icon Font or Sprite, Settings, Trash), and a slot on the right where the Icons screen places Upload icons. A draft says so next to its type. Under the bar: a note when it is read-only for you.
import { Archive, ArrowLeft, Check, Settings, Share2, Trash2, Type, Layers, Shapes } from "lucide-react";
import { useContext, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { updateProject } from "../../api/projects";
import type { ProjectDetail } from "../../api/types";
import aiIconUrl from "../../assets/ai-icon.svg";
import { HeaderSlotContext } from "../../context/headerSlotContext";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { cn } from "../../lib/cn";
import { GENERAL } from "../../lib/libraries";
import { clearNewIconBadges } from "../../lib/newIconBadges";
import Badge from "../ui/Badge";
import { Button, IconButton } from "../ui/Button";
import { PurposeBadge, VisibilityBadge } from "../projects/ProjectBadges";
import ShareProjectDialog from "../projects/ShareProjectDialog";

const pillClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "inline-flex h-7.5 items-center gap-2 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
    isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
  );

const countClass = "font-mono text-[11px] font-normal text-muted-foreground";

type ProjectHeaderProps = {
  project: ProjectDetail;
  actionsRef?: (node: HTMLDivElement | null) => void;
  // Called after sharing or the draft status was changed, so the page can load the project again.
  onSharingChanged?: () => void;
};

export default function ProjectHeader({ project, actionsRef, onSharingChanged }: ProjectHeaderProps) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const [sharing, setSharing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const isFont = project.purpose === "font";
  const { search } = useLocation();
  const navigate = useNavigate();
  const crumbSlot = useContext(HeaderSlotContext);
  const isOwned = project.owner.id === currentUser?.id;
  const dashboardTab = isOwned ? "mine" : project.visibility === "organization" ? "community" : "shared";
  const dashboardGroup = isOwned ? project.groupId ?? GENERAL : GENERAL;

  async function publish() {
    setPublishing(true);
    try {
      await updateProject(project.id, { isArchived: false });
      onSharingChanged?.();
      showToast(`Published “${project.name}”.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not publish the library.", "error");
    } finally {
      setPublishing(false);
    }
  }

  // The breadcrumb lives in the top bar; without one (no bar around this screen) it is shown here.
  const breadcrumb = (
      <nav aria-label="Breadcrumb" className="flex w-full min-w-0 justify-center">
        <ol className="flex w-fit max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-lg px-2 py-1 text-[13px]">
          <li className="hidden shrink-0 sm:block">
            <Link to="/dashboard" onClick={() => clearNewIconBadges(project.id)} className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              Home
            </Link>
          </li>
          <li aria-hidden="true" className="hidden shrink-0 text-muted-foreground sm:block">
            /
          </li>
          <li aria-current="page" title={project.name} className="min-w-0 max-w-[14vw] flex-1 truncate font-semibold">
            {project.name}
          </li>
        </ol>
      </nav>
  );

  return (
    <header className="border-b border-border bg-background">
      {crumbSlot ? createPortal(breadcrumb, crumbSlot) : <div className="px-4 pt-3 sm:px-6">{breadcrumb}</div>}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3  py-3 px-4 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <div className="flex min-w-0 items-center gap-3">
          <IconButton
            label="Back to dashboard"
            onClick={() => {
              clearNewIconBadges(project.id);
              navigate(`/dashboard?${new URLSearchParams({ tab: dashboardTab, group: dashboardGroup })}`);
            }}
            className="h-10 w-10 border border-border text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
          </IconButton>
          <h1 title={project.name} className="max-w-26 truncate text-base font-bold leading-6 tracking-tight">{project.name}</h1>
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5 whitespace-nowrap">
            <VisibilityBadge visibility={project.visibility} />
            <PurposeBadge purpose={project.purpose} />
            {project.isArchived && (
              <Badge className="border-transparent bg-draft-soft text-draft-strong" icon={<Archive aria-hidden="true" className="h-3 w-3" />}>
                Draft
              </Badge>
            )}
            {project.createdVia === "mcp" && (
              <span role="img" aria-label="Created with MCP" title="Created with MCP">
                <img src={aiIconUrl} alt="" aria-hidden="true" className="h-4 w-4" />
              </span>
            )}
          </div>
        </div>

        <nav aria-label="Library Sections" className="flex min-h-9 flex-wrap items-center justify-center gap-0.5 justify-self-center rounded-lg border border-border bg-muted p-0.5">
          {/* Absolute paths: relative links would resolve against the current section. */}
          <NavLink to={`/projects/${project.id}`} end className={pillClass}>
            <Layers aria-hidden="true" className="h-4 w-4" />
            Icons
            <span className={countClass}>{project.iconCount}</span>
          </NavLink>
          <NavLink to={{ pathname: `/projects/${project.id}/${isFont ? "font" : "sprite"}`, search }} onClick={() => clearNewIconBadges(project.id)} className={pillClass}>
            {isFont ? <Type aria-hidden="true" className="h-4 w-4" /> : <Shapes aria-hidden="true" className="h-4 w-4" />}
            {isFont ? "Font Builder" : "Sprite Builder"}
          </NavLink>
          <NavLink to={`/projects/${project.id}/trash`} onClick={() => clearNewIconBadges(project.id)} className={pillClass}>
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Trash
          </NavLink>
        </nav>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 lg:ml-0">
          {/* A draft (only ever a Community library) is hidden while its owner changes it, so publishing takes the place of sharing. */}
          {project.isArchived && project.access.canManage && (
            <Button icon={<Check aria-hidden="true" className="h-4 w-4" />} loading={publishing} onClick={() => void publish()}>
              Publish
            </Button>
          )}
          {!project.isArchived && (
            <Button icon={<Share2 aria-hidden="true" className="h-4 w-4" />} onClick={() => setSharing(true)}>
              Share
            </Button>
          )}
          <NavLink
            to={`/projects/${project.id}/settings`}
            aria-label="Library Settings"
            onClick={() => clearNewIconBadges(project.id)}
            className={({ isActive }) => cn(pillClass({ isActive }), "h-9 w-9 justify-center border border-border px-0")}
          >
            <Settings aria-hidden="true" className="h-5 w-5" />
          </NavLink>
          <div ref={actionsRef} className="flex flex-wrap items-center justify-end gap-2 empty:hidden" />
        </div>
      </div>

      {!project.access.canEdit && (
        <p role="note" className="mx-4 mb-3 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground sm:mx-6">
          You can view this library but not change it. You can download icons or copy them into your own libraries.
        </p>
      )}
      <ShareProjectDialog open={sharing} project={project} onClose={() => setSharing(false)} {...(onSharingChanged ? { onChanged: onSharingChanged } : {})} />
    </header>
  );
}
