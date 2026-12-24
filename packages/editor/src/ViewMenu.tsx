import { useEffect, useId, useRef, useState } from "react";

export type ViewMenuItem = {
  label: string;
  checked: boolean;
  onToggle: () => void;
};

type ViewSectionOption = {
  id: string;
  label: string;
  swatch?: string;
};

type ViewChoiceSection = {
  value: string;
  disabled?: boolean;
  options: ViewSectionOption[];
  onChange: (id: string) => void;
  label: string;
  summary?: string;
  commands?: { label: string; disabled?: boolean; onSelect: () => void }[];
};

type ViewSection =
  | ViewChoiceSection
  | {
      label: string;
      sections: ViewSection[];
    };

const itemSelector = '[role="menuitemcheckbox"], [role="menuitem"], [role="menuitemradio"]';

export function ViewMenu({
  items,
  sections = [],
}: {
  items: ViewMenuItem[];
  sections?: ViewSection[];
}) {
  const [open, setOpen] = useState(false);
  const [openSection, setOpenSection] = useState<string[]>([]);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>(itemSelector)?.focus();
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) {
        setOpenSection([]);
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  function openSubmenu(trigger: HTMLButtonElement) {
    setOpenSection(JSON.parse(trigger.dataset.viewSection ?? "[]") as string[]);
    requestAnimationFrame(() => {
      // A quick Tab or a direct option focus must win over deferred menu focus.
      if (document.activeElement === trigger)
        trigger.nextElementSibling?.querySelector<HTMLButtonElement>(itemSelector)?.focus();
    });
  }

  function keys(e: React.KeyboardEvent) {
    const active = document.activeElement as HTMLButtonElement | null;
    const current = active?.closest('[role="menu"]');
    if (!current || !active) return;
    const all = Array.from(current.querySelectorAll<HTMLButtonElement>(itemSelector)).filter(
      (row) => row.closest('[role="menu"]') === current,
    );
    const i = all.indexOf(active);
    if (e.key === "ArrowRight" && active.dataset.viewSection) {
      e.preventDefault();
      openSubmenu(active);
    } else if (e.key === "ArrowLeft" && current !== menu.current) {
      e.preventDefault();
      const trigger = current.previousElementSibling;
      if (trigger instanceof HTMLButtonElement) {
        const path = JSON.parse(trigger.dataset.viewSection ?? "[]") as string[];
        setOpenSection(path.slice(0, -1));
        trigger.focus();
      }
    } else if (e.key === "ArrowDown") {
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
      all.at(-1)?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpenSection([]);
      setOpen(false);
      requestAnimationFrame(() => button.current?.focus());
    }
  }
  function renderSections(
    entries: ViewSection[],
    ancestry: string[],
    parentId: string,
  ): React.ReactNode {
    return entries.map((section, index) => {
      const sectionId = parentId + "-" + index;
      const path = [...ancestry, sectionId];
      const expanded = openSection[ancestry.length] === sectionId;
      const choices = "sections" in section ? null : section;
      const summary = choices?.summary;
      return (
        <div key={section.label}>
          <button
            role="menuitem"
            className="menu-disclosure"
            data-view-section={JSON.stringify(path)}
            aria-haspopup="menu"
            aria-expanded={expanded}
            aria-controls={expanded ? sectionId : undefined}
            aria-description={summary}
            onClick={(event) => {
              if (event.detail === 0) openSubmenu(event.currentTarget);
              else setOpenSection(expanded ? ancestry : path);
            }}
          >
            {section.label}
            <span className="view-section-tail" aria-hidden="true">
              {summary && <span>{summary}</span>}
              <span>{expanded ? "⌄" : "›"}</span>
            </span>
          </button>
          {expanded && (
            <div role="menu" id={sectionId} aria-label={section.label} className="view-section">
              {"sections" in section && renderSections(section.sections, path, sectionId)}
              {choices?.commands?.map((command) => (
                <button
                  key={command.label}
                  role="menuitem"
                  aria-disabled={command.disabled || undefined}
                  onClick={() => {
                    if (!command.disabled) command.onSelect();
                  }}
                >
                  {command.label}
                </button>
              ))}
              {!!choices?.commands?.length && <hr role="separator" />}
              {choices?.options.map((o) => (
                <button
                  key={o.id}
                  role="menuitemradio"
                  className="menu-choice"
                  aria-disabled={choices.disabled || undefined}
                  aria-checked={choices.value === o.id}
                  onClick={() => {
                    if (!choices.disabled) choices.onChange(o.id);
                  }}
                >
                  <span className="menu-indicator" aria-hidden="true">
                    {choices.value === o.id ? "✓" : ""}
                  </span>
                  {o.swatch && (
                    <span
                      className="theme-swatch"
                      aria-hidden="true"
                      style={{ background: o.swatch }}
                    />
                  )}
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    });
  }
  return (
    <div className="view-menu">
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpenSection([]);
          setOpen(!open);
        }}
      >
        View
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="View"
          className="view-menu-list view-options"
          onKeyDown={keys}
        >
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitemcheckbox"
              className="menu-choice"
              aria-checked={it.checked}
              onClick={it.onToggle}
            >
              <span className="menu-indicator" aria-hidden="true">
                {it.checked ? "✓" : ""}
              </span>
              {it.label}
            </button>
          ))}
          {renderSections(sections, [], id)}
        </div>
      )}
    </div>
  );
}
