// The Share box of a library, the same for everyone who can open it, laid out like the reference design: who has access (SharingPanel), then Copy link and Done.
import { Check, Link } from "lucide-react";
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
      title="Share library"
      {...(project ? { description: project.name } : {})}
      autoFocusField={false}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={copyLink}
            className="-ml-3 mr-auto"
            title={link}
            icon={copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Link aria-hidden="true" className="h-4 w-4" />}
          >
            {copied ? "Link copied" : "Copy link"}
          </Button>
          <Button onClick={close} className="rounded-full border-transparent bg-foreground px-5 text-background hover:bg-foreground hover:opacity-90">
            Done
          </Button>
        </>
      }
    >
      {project && <SharingPanel key={project.id} projectId={project.id} onChanged={onChanged} />}
      <p role="status" aria-live="polite" className={failed ? "mt-3 text-sm font-medium text-destructive" : "sr-only"}>
        {failed ? `Could not copy to the clipboard. Copy this link yourself: ${link}` : copied ? "Link copied to the clipboard." : ""}
      </p>
    </Dialog>
  );
}
