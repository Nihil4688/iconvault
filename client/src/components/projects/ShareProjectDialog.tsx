// The Share box of a library, the same for everyone who can open it: who has access (SharingPanel) and its link, with a button that copies it.
import { Check, Copy, Link } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ProjectSummary } from "../../api/types";
import { copyText } from "../../lib/clipboard";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import SharingPanel from "./SharingPanel";

type ShareProjectDialogProps = {
  open: boolean;
  project: ProjectSummary | null;
  onClose: () => void;
  // Called after every saved change, so the screen behind can refresh.
  onChanged?: () => void;
};

export default function ShareProjectDialog({ open, project, onClose, onChanged }: ShareProjectDialogProps) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const link = project ? `${window.location.origin}/projects/${project.id}` : "";

  function close() {
    window.clearTimeout(timer.current);
    setCopied(false);
    setFailed(false);
    onClose();
  }

  async function copyLink() {
    const ok = await copyText(link);
    setCopied(ok);
    setFailed(!ok);
    window.clearTimeout(timer.current);
    if (ok) timer.current = window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Share “${project?.name ?? ""}”`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
          <Button
            variant="primary"
            onClick={copyLink}
            icon={copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
          >
            {copied ? "Copied" : "Copy Link"}
          </Button>
        </>
      }
    >
      {project && (
        <div className="mb-5 border-b border-border pb-5">
          <SharingPanel key={project.id} projectId={project.id} onChanged={onChanged} />
        </div>
      )}
      <div>
        <div className="mb-2 text-sm font-medium text-foreground">
          Library Link
        </div>
        <div className="flex h-10 items-center rounded-lg border border-border bg-muted px-3 text-sm text-foreground">
          <Link aria-hidden="true" className="mr-3 h-4 w-4 shrink-0" />
          <span className="truncate" title={link}>
            {link}
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {project?.visibility === "public" ? "Anyone signed in to IconVault can open this link." : "This link only opens for people who have access."}
      </p>
      <p role="status" aria-live="polite" className={failed ? "mt-3 text-sm font-medium text-destructive" : "sr-only"}>
        {failed ? "Could not copy to the clipboard. Select the link and copy it yourself." : copied ? "Link copied to the clipboard." : ""}
      </p>
    </Dialog>
  );
}
