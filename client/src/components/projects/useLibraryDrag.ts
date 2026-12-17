// Drag and drop on the home screen, for your own libraries and groups: drag a library card onto a group (in the sidebar or on the page) to move it there, General to take it out of its group; drag one of your groups above or below another to change their order. Uses the browser's own drag and drop. Keyboard users have Move up / Move down in the group menu and the group field in a library's details.
import { useState, type DragEvent } from "react";
import { GENERAL } from "../../lib/libraries";

export type DragItem = { kind: "library"; id: string; groupId: string | null } | { kind: "group"; id: string };

// How a place shows the drag over it: a library would land in it, or a group would go before or after it.
export type DropState = "library" | "before" | "after" | null;

type Options = {
  // Move a library to a group (null: General).
  onMoveLibrary: (libraryId: string, groupId: string | null) => void;
  // Put a group just before or after another one.
  onMoveGroup: (groupId: string, targetId: string, place: "before" | "after") => void;
};

const TYPE = "application/x-iconvault-item";

// The order after moving `moved` before or after `target`.
export function reorder(ids: string[], moved: string, target: string, place: "before" | "after"): string[] {
  if (moved === target) return ids;
  const rest = ids.filter((id) => id !== moved);
  const at = rest.indexOf(target);
  if (at === -1) return ids;
  rest.splice(place === "before" ? at : at + 1, 0, moved);
  return rest;
}

export function useLibraryDrag({ onMoveLibrary, onMoveGroup }: Options) {
  const [active, setActive] = useState<DragItem | null>(null);
  // Which place the pointer is over, with how it would drop there ("sidebar:abc:library").
  const [over, setOver] = useState<{ key: string; state: Exclude<DropState, null> } | null>(null);

  function end() {
    setActive(null);
    setOver(null);
  }

  function start(event: DragEvent, item: DragItem, label: string) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(TYPE, item.id);
    // Something readable if it is dropped outside the page.
    event.dataTransfer.setData("text/plain", label);
    setActive(item);
  }

  // A library card you can pick up.
  function libraryHandle(library: { id: string; name: string; groupId: string | null }) {
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => start(event, { kind: "library", id: library.id, groupId: library.groupId }, library.name),
      onDragEnd: end,
    };
  }

  // One of your groups you can pick up to move.
  function groupHandle(group: { id: string; name: string }) {
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => start(event, { kind: "group", id: group.id }, group.name),
      onDragEnd: end,
    };
  }

  // What a dragged item would do if dropped on this place, or null when it cannot land here.
  function dropFor(event: DragEvent, groupId: string, reorderable: boolean): Exclude<DropState, null> | null {
    if (!active) return null;
    if (active.kind === "library") return (active.groupId ?? GENERAL) === groupId ? null : "library";
    if (!reorderable || active.id === groupId) return null;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? "before" : "after";
  }

  // A group as a place to drop on: libraries land in it; groups (when it is one of yours) go before or after it. `groupId` is GENERAL for General. `key` tells apart the same group in the sidebar and on the page.
  function dropTarget(groupId: string, key: string, reorderable = false) {
    return {
      onDragOver: (event: DragEvent) => {
        const state = dropFor(event, groupId, reorderable);
        if (!state) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (over?.key !== key || over.state !== state) setOver({ key, state });
      },
      onDragLeave: (event: DragEvent) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setOver((current) => (current?.key === key ? null : current));
      },
      onDrop: (event: DragEvent) => {
        const state = dropFor(event, groupId, reorderable);
        if (!state || !active) return;
        event.preventDefault();
        if (active.kind === "library") onMoveLibrary(active.id, groupId === GENERAL ? null : groupId);
        else onMoveGroup(active.id, groupId, state === "before" ? "before" : "after");
        end();
      },
    };
  }

  // How a place should look right now.
  function stateOf(key: string): DropState {
    return over?.key === key ? over.state : null;
  }

  return { active, libraryHandle, groupHandle, dropTarget, stateOf };
}

export type LibraryDrag = ReturnType<typeof useLibraryDrag>;

// How a row or group shows a drag over it: a ring when a library would land in it, a line where a group would go.
export function dropClass(state: DropState) {
  if (state === "library") return "rounded-lg bg-primary/10 ring-2 ring-inset ring-primary";
  if (state === "before") return "before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-primary";
  if (state === "after") return "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary";
  return "";
}
