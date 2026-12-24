import { useId, useLayoutEffect, useRef, useState } from "react";
import { depictionIcons, type DepictionIcon } from "@archie/model/context";
import { depictionIconCatalogue } from "./depiction-icons";
import { DepictionGlyph } from "./DepictionGlyph";

const groups = new Map<string, DepictionIcon[]>();
for (const icon of depictionIcons) {
  const [category] = depictionIconCatalogue[icon];
  const icons = groups.get(category) ?? [];
  icons.push(icon);
  groups.set(category, icons);
}

export function DepictionIconPicker({
  value,
  onChoose,
}: {
  value: DepictionIcon | null;
  onChoose: (icon: DepictionIcon | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const panel = useId();
  const label = value ? depictionIconCatalogue[value][1] : "No icon";

  useLayoutEffect(() => {
    if (!open) return;
    panelRef.current?.scrollIntoView({ block: "nearest" });
    field.current?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    setOpen(false);
    setSearch("");
    trigger.current?.focus();
  }

  function choose(icon: DepictionIcon | null) {
    close();
    onChoose(icon);
  }

  const words = search.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const visible = [...groups]
    .map(
      ([category, icons]) =>
        [
          category,
          icons.filter((icon) => {
            const text =
              icon +
              " " +
              depictionIconCatalogue[icon][1].toLowerCase() +
              " " +
              category.toLowerCase();
            return words.every((word) => text.includes(word));
          }),
        ] as const,
    )
    .filter(([, icons]) => icons.length);
  return (
    <div
      className="depiction-icon-picker"
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="depiction-icon-trigger"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span>Icon: {label}</span>
        {value && <DepictionGlyph icon={value} size={18} />}
      </button>
      {open && (
        <div ref={panelRef} id={panel} className="depiction-icon-panel">
          <input
            ref={field}
            type="search"
            aria-label="Search icons"
            placeholder="Search icons"
            value={search}
            onChange={(event) => {
              if (results.current) results.current.scrollTop = 0;
              setSearch(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
          <button type="button" aria-pressed={value === null} onClick={() => choose(null)}>
            No icon
          </button>
          <div ref={results} className="depiction-icon-results">
            {!visible.length && <p role="status">No matching icons.</p>}
            {visible.map(([category, icons]) => (
              <div key={category} role="group" aria-label={category}>
                <p className="depiction-icon-category">{category}</p>
                <div className="depiction-icon-grid">
                  {icons.map((icon) => (
                    <button
                      key={icon}
                      type="button"
                      aria-label={depictionIconCatalogue[icon][1]}
                      aria-pressed={value === icon}
                      title={depictionIconCatalogue[icon][1]}
                      onClick={() => choose(icon)}
                    >
                      <DepictionGlyph icon={icon} size={20} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
