import { useEffect, useRef, useState } from "react";

export type EditMenuItem = {
  label: string;
  // Guards map to aria-disabled rather than the disabled attribute (n-M2): the
  // command stays focusable and announces its guard state, and the click is a
  // no-op while guarded, matching the toolbar buttons it replaces.
  disabled?: boolean;
  ariaLabel?: string;
  onSelect: () => void;
};

// Edit menu (archie #8, R7-j): Undo/Redo moved out of the History toolbar into
// the menu bar, between File and View. Same commands and guards as the toolbar
// they replace; the accessible name carries the action ("Undo Move Shop
// platform"). Follows the ViewMenu/FileMenu menu contract: role="menu",
// arrow-key navigation, Escape closes one level and returns focus to the
// trigger, outside click dismisses, Tab exits.
export function EditMenu({ items }: { items: EditMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  function keys(e: React.KeyboardEvent) {
    const all = Array.from(
      menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      all[(i + 1) % all.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      all[(i - 1 + all.length) % all.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      all[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      all[all.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      requestAnimationFrame(() => button.current?.focus());
    }
  }
  return (
    // Shared Docked Studio menu styling: reuses the .view-menu/.view-menu-list
    // classes approved in #57 so the three menus read as one bar.
    <div className="view-menu">
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Edit
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Edit" className="view-menu-list" onKeyDown={keys}>
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              aria-disabled={it.disabled || undefined}
              aria-label={it.ariaLabel}
              onClick={() => {
                if (it.disabled) return;
                setOpen(false);
                it.onSelect();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
