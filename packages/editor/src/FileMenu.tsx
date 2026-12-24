import { useEffect, useRef, useState, type RefObject } from "react";
import type { EditorPort, LibraryEntry } from "./authority";

export type FileMenuItem = {
  label: string;
  disabled?: boolean;
  onSelect: () => void;
};

const segments = (path: string) => path.split(/[\\/]/).filter(Boolean);
const filename = (path: string) => {
  const parts = segments(path);
  return parts[parts.length - 1] ?? path;
};

// Row labels show the model name and filename; when two entries share that
// label, the nearest differing parent folders are appended (nearest first) so
// identical filenames stay distinguishable, and the label wraps instead of
// clipping at narrow widths. Accessible names always carry the full path, so
// a tight width never loses identity (design note rev 3, ticket #6 review).
function rowLabels(entries: LibraryEntry[]): string[] {
  const base = entries.map((e) => `${e.name} · ${filename(e.path)}`);
  const counts = new Map<string, number>();
  for (const label of base) counts.set(label, (counts.get(label) ?? 0) + 1);
  const colliding = base.flatMap((label, i) => ((counts.get(label) ?? 0) > 1 ? [i] : []));
  if (!colliding.length) return base;
  const labels = [...base];
  const depth = Math.max(...colliding.map((i) => segments(entries[i].path).length - 1));
  for (let level = 1; level <= depth; level++) {
    for (const i of colliding) {
      const parents = segments(entries[i].path).slice(0, -1).slice(-level).reverse();
      labels[i] = `${base[i]} — ${parents.join(" / ")}`;
    }
    const next = new Map<string, number>();
    for (const label of labels) next.set(label, (next.get(label) ?? 0) + 1);
    if ([...next.values()].every((count) => count === 1)) return labels;
  }
  return labels;
}

// File menu with capability-dependent Export and Open Recent submenus.
// Also used on the start screen. Follows the ViewMenu structure:
// role="menu", arrow-key navigation, Escape closes one level and returns
// focus to that level's trigger, outside click dismisses, Tab exits.
export function FileMenu({
  items,
  exportItems = [],
  library,
  switching = false,
  announce,
  onMembershipChange,
  buttonRef,
}: {
  items: FileMenuItem[];
  exportItems?: FileMenuItem[];
  library?: EditorPort["library"];
  switching?: boolean;
  announce?: (message: string) => void;
  // QA-07 follow-up: called with the path of a forget the durable store
  // confirmed, so a parent banner can re-check its recovery route. Scoped to
  // this menu instance; it never moves focus or announces from here.
  onMembershipChange?: (path: string) => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<"recent" | "export" | null>(null);
  const recentOpen = activeSubmenu === "recent";
  const exportOpen = activeSubmenu === "export";
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  // Only the newest list fetch for the open submenu instance may apply: a
  // late reply from a dismissed or superseded read must not replace a newer
  // view (plan R5, Task 2 failure contract).
  const fetchId = useRef(0);
  // Every dismissal — the File menu closing or only the Open Recent submenu —
  // retires the request generation synchronously inside closeMenus, so an
  // Open or Remove reply that lands after its menu closed or unmounted cannot
  // announce, move focus, or replace rows in whatever menu is open now
  // (QA-05/06). The same lifetime guards the list fetch below.
  const retire = useRef(0);
  // Mounted state is compared live after each await, not captured before.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const own = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? own;
  const menu = useRef<HTMLDivElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const exportTrigger = useRef<HTMLButtonElement>(null);
  const exportSubmenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus();
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) {
        closeMenus();
      }
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, button]);
  // The list is fetched each time the submenu opens (design note rev 3). A
  // rejected read ends loading with the failure report and a keyboard-reachable
  // Retry; it never becomes the empty-history state (plan R5, Task 2).
  useEffect(() => {
    if (!recentOpen || !library) return;
    const id = ++fetchId.current;
    const live = () => fetchId.current === id;
    library
      .list()
      .then((list) => {
        if (live()) {
          setEntries(list);
          setLoadError("");
        }
      })
      .catch(() => {
        if (live()) setLoadError("Couldn't load recent drawings");
      });
    return () => {
      fetchId.current++;
    };
  }, [recentOpen, library, retry]);
  // Opening the submenu focuses its first available command, and the focused
  // command scrolls into view (Design Lead keyboard contract). loadError is a
  // dependency because the failure branch swaps in the Retry command after the
  // initial render.
  useEffect(() => {
    if (!recentOpen || pendingFocus) return;
    if (submenu.current?.contains(document.activeElement)) return;
    const first = submenu.current?.querySelector<HTMLButtonElement>(
      '[role="menuitem"]:not([disabled])',
    );
    first?.focus();
    first?.scrollIntoView({ block: "nearest" });
  }, [recentOpen, entries, loadError, pendingFocus]);
  useEffect(() => {
    if (exportOpen)
      exportSubmenu.current
        ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
        ?.focus();
  }, [exportOpen]);
  // After a removal: focus the next entry's Remove command, the previous
  // entry's if the row was last, or the Open Recent trigger if the list is
  // now empty (design note rev 3).
  useEffect(() => {
    if (!pendingFocus) return;
    const target =
      pendingFocus === "trigger"
        ? trigger.current
        : (Array.from(
            submenu.current?.querySelectorAll<HTMLButtonElement>('[data-kind="remove"]') ?? [],
          ).find((el) => el.dataset.path === pendingFocus) ?? null);
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
    setPendingFocus(null);
  }, [pendingFocus]);
  // Every dismissal — Escape, Tab, outside click, blur, an item pick, or a
  // completed open — goes through here: it retires the request generation
  // synchronously, then closes the Open Recent submenu and, unless
  // submenuOnly, the whole File menu. A reply that lands after any of these
  // can no longer announce, move focus, or replace rows in whatever menu is
  // open now (QA-05/06).
  function closeMenus(opts: { submenuOnly?: boolean; refocus?: "button" | "trigger" } = {}) {
    retire.current++;
    const origin = exportOpen ? exportTrigger : trigger;
    setActiveSubmenu(null);
    if (!opts.submenuOnly) setOpen(false);
    if (opts.refocus === "button") requestAnimationFrame(() => button.current?.focus());
    else if (opts.refocus === "trigger") requestAnimationFrame(() => origin.current?.focus());
  }
  function move(e: React.KeyboardEvent, scope: HTMLElement | null) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const all = Array.from(
      scope?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? [],
    ).filter((el) => el.closest('[role="menu"]') === scope);
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key === "Home") all[0]?.focus();
    else all[all.length - 1]?.focus();
    document.activeElement?.scrollIntoView({ block: "nearest" });
  }
  function keys(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      // Menu Escape is consumed before editor shortcuts (design note rev 3).
      e.stopPropagation();
      if (activeSubmenu) closeMenus({ submenuOnly: true, refocus: "trigger" });
      else closeMenus({ refocus: "button" });
      return;
    }
    if (e.key === "Tab") {
      // Tab exits the menus entirely; the default focus move proceeds.
      closeMenus();
      return;
    }
    const child = exportOpen ? exportSubmenu.current : submenu.current;
    if (activeSubmenu && e.key === "ArrowLeft") {
      e.preventDefault();
      closeMenus({ submenuOnly: true, refocus: "trigger" });
      return;
    }
    if (activeSubmenu && child?.contains(e.target as Node)) {
      move(e, child);
      return;
    }
    if (e.key === "ArrowRight") {
      const focused = document.activeElement;
      if (focused === exportTrigger.current) {
        e.preventDefault();
        openSubmenu("export");
        return;
      }
      if (focused === trigger.current) {
        e.preventDefault();
        openSubmenu("recent");
        return;
      }
    }
    move(e, menu.current);
  }
  function openSubmenu(next: "export" | "recent") {
    if (activeSubmenu === next) return;
    // An in-flight recent action must never close or focus another submenu.
    retire.current++;
    setActiveSubmenu(next);
  }
  async function openEntry(entry: LibraryEntry) {
    if (!library) return;
    // Capture the originating menu/action generation at dispatch; the reply is
    // compared against the live generation and mounted state AFTER the await,
    // so a dismissal or supersession while the request was in flight retires
    // the reply without an announcement, focus move or menu change (QA-05).
    const gen = retire.current;
    try {
      // A fresh reply — true (activated) or false (quiet cancellation) —
      // closes the menu that asked; only a rejection carries a reportable,
      // path-specific failure, and it is announced solely while its submenu
      // is still the current one (plan R5, QA-05).
      await library.open(entry.path);
      if (!alive.current || retire.current !== gen) return;
      closeMenus({ refocus: "button" });
    } catch (e) {
      if (!alive.current || retire.current !== gen) return;
      closeMenus({ refocus: "button" });
      announce?.(e instanceof Error ? e.message : String(e));
    }
  }
  async function removeEntry(entry: LibraryEntry, index: number) {
    if (!library) return;
    const gen = retire.current;
    try {
      // Success is announced only after the store confirms the removal.
      const remaining = await library.forget(entry.path);
      // The store-confirmed forget is reported to the parent even if the
      // submenu was dismissed meanwhile — the parent only re-checks
      // membership; focus, rows and announcements stay fenced below, so a
      // late reply cannot focus or surface an error in the menu open now.
      if (alive.current) onMembershipChange?.(entry.path);
      // The durable store has already dropped the row, but an obsolete reply
      // returns before touching fetchId, rows, announcements or focus, so
      // the current list never applies a stale payload (QA-06).
      if (!alive.current || retire.current !== gen) return;
      // A completed removal ends any in-flight list read's lifetime so a
      // late reply cannot replace the post-removal view (ticket #6 review).
      fetchId.current++;
      setEntries(remaining);
      announce?.(`Removed ${entry.name} from Open Recent`);
      if (!remaining.length) setPendingFocus("trigger");
      else setPendingFocus((remaining[index] ?? remaining[index - 1]).path);
    } catch (e) {
      if (!alive.current || retire.current !== gen) return;
      // The row, its file, membership and the active drawing all survive;
      // focus stays on this row's Remove so the attempt can be repeated.
      announce?.((e instanceof Error ? e.message : String(e)) + " — the entry was kept.");
      setPendingFocus(entry.path);
    }
  }
  const labels = entries ? rowLabels(entries) : [];
  return (
    // Shared Docked Studio menu styling (design note rev 3): the File menu
    // reuses the .view-menu/.view-menu-list classes approved in #57.
    <div className="view-menu" onKeyDown={open ? keys : undefined}>
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? closeMenus() : setOpen(true))}
      >
        File
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="File"
          className="view-menu-list"
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null;
            if (!menu.current?.contains(next) && !button.current?.contains(next)) {
              closeMenus();
            }
          }}
        >
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                closeMenus();
                it.onSelect();
              }}
            >
              {it.label}
            </button>
          ))}
          {exportItems.length > 0 && (
            <div className="recent-wrap">
              <button
                ref={exportTrigger}
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={exportOpen}
                className="menu-disclosure"
                onClick={() => openSubmenu("export")}
              >
                <span>Export</span>
                <span aria-hidden="true">›</span>
              </button>
              {exportOpen && (
                <div
                  ref={exportSubmenu}
                  role="menu"
                  aria-label="Export"
                  className="recent-submenu file-export-submenu"
                >
                  {exportItems.map((it) => (
                    <button
                      key={it.label}
                      role="menuitem"
                      disabled={it.disabled}
                      onClick={() => {
                        closeMenus();
                        it.onSelect();
                      }}
                    >
                      {it.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {library && (
            <>
              <hr />
              <div className="recent-wrap">
                <button
                  ref={trigger}
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={recentOpen}
                  onClick={() => openSubmenu("recent")}
                >
                  <span>Open Recent</span>
                  <span aria-hidden="true">›</span>
                </button>
                {recentOpen && (
                  <div
                    ref={submenu}
                    role="menu"
                    aria-label="Open Recent"
                    className="recent-submenu"
                  >
                    {loadError ? (
                      <>
                        <p role="alert">{loadError}</p>
                        <button
                          role="menuitem"
                          onClick={() => {
                            setLoadError("");
                            setRetry((n) => n + 1);
                          }}
                        >
                          Retry
                        </button>
                      </>
                    ) : entries === null ? (
                      <p aria-busy="true">Loading…</p>
                    ) : entries.length === 0 ? (
                      <button role="menuitem" disabled>
                        No recent drawings
                      </button>
                    ) : (
                      entries.map((entry, i) => (
                        <div className="recent-row" key={entry.path}>
                          <button
                            role="menuitem"
                            data-kind="open"
                            data-path={entry.path}
                            title={entry.path}
                            disabled={switching}
                            // The full path (folder and filename) is in the
                            // accessible name, so two copies of one model in
                            // a single folder never share identical commands
                            // (ticket #6 review).
                            aria-label={`Open ${entry.name} from ${entry.path}`}
                            onClick={() => void openEntry(entry)}
                          >
                            {labels[i]}
                          </button>
                          <button
                            role="menuitem"
                            data-kind="remove"
                            data-path={entry.path}
                            disabled={switching}
                            aria-label={`Remove ${entry.name} from Open Recent (${entry.path})`}
                            title={`Remove ${entry.name} from Open Recent (${entry.path})`}
                            onClick={() => void removeEntry(entry, i)}
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
