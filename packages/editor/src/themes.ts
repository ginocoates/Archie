// Theme palettes (design.md): Charcoal & Amber is the default for someone
// who has not chosen a theme. Symbol geometry and meaning are identical
// across palettes; only colour values and default line patterns differ. Colour values come from the
// prototype (prototypes/editor-layouts/index.html): slate is its :root set,
// paper its [data-theme=paper] set, ink its [data-theme=ink] set. The
// cssVars are applied to the ContextEditor root as inline custom properties;
// context.css :root carries the charcoal-amber values so first paint needs
// no JS.
import type { Model, RelationshipLineStyle, SuppliedTheme } from "@archie/model/context";

export type Theme = {
  id: string;
  modelId: SuppliedTheme;
  relationshipPattern: RelationshipLineStyle;
  label: string;
  // Real CSS property (not a custom property): applied as the inline
  // `colorScheme` style so React accepts it (kebab-case "color-scheme" in a
  // style object triggers "Unsupported style property" warnings).
  scheme: "dark" | "light";
  cssVars: Record<string, string>;
};

// Shared with context.css :root (Task 9 Step 2) — both must list exactly the
// same variables for every palette so :root defaults never drift.
const VARS = [
  "--archie-paper",
  "--archie-panel",
  "--archie-surface",
  "--archie-hover",
  "--archie-line",
  "--archie-ink",
  "--archie-muted",
  "--archie-accent",
  "--archie-accent-hover",
  "--archie-accent-ink",
  "--archie-focus",
  "--archie-card",
  "--archie-card-person",
  "--archie-note-paper",
  "--archie-warn",
  "--archie-danger",
  "--archie-backdrop",
] as const;
export type ThemeVar = (typeof VARS)[number];

export const DEFAULT_THEME = "charcoal-amber";

export const THEMES: Theme[] = [
  {
    id: "charcoal-amber",
    modelId: "archie-charcoal-amber-1",
    relationshipPattern: "solid",
    label: "Charcoal & Amber",
    scheme: "dark",
    // Prototype [data-theme=ink] set.
    cssVars: {
      "--archie-paper": "#15181e",
      "--archie-panel": "#22262e",
      "--archie-surface": "#292e37",
      "--archie-hover": "#493829",
      "--archie-line": "#4d5664",
      "--archie-ink": "#f4f0e9",
      "--archie-muted": "#c0b9af",
      "--archie-accent": "#f0b86c",
      "--archie-accent-hover": "#f0b86c",
      "--archie-accent-ink": "#241a11",
      "--archie-focus": "#f0b86c",
      "--archie-card": "#292e37",
      "--archie-card-person": "#493829",
      "--archie-note-paper": "#3d3529",
      "--archie-warn": "#4d3b17",
      "--archie-danger": "#e78b6f",
      "--archie-backdrop": "#000000aa",
    },
  },
  {
    id: "slate-blue",
    modelId: "archie-slate-blue-1",
    relationshipPattern: "dashed",
    label: "Slate & Blue",
    scheme: "light",
    // Prototype :root (slate) set.
    cssVars: {
      "--archie-paper": "#edf1f6",
      "--archie-panel": "#ffffff",
      "--archie-surface": "#f3f6fa",
      "--archie-hover": "#e2ecff",
      "--archie-line": "#cbd5e1",
      "--archie-ink": "#1d293a",
      "--archie-muted": "#465871",
      "--archie-accent": "#285ac1",
      "--archie-accent-hover": "#354761",
      "--archie-accent-ink": "#ffffff",
      "--archie-focus": "#245bcb",
      "--archie-card": "#f3f6fa",
      "--archie-card-person": "#e2ecff",
      "--archie-note-paper": "#fff0d0",
      "--archie-warn": "#f8efd5",
      "--archie-danger": "#9b2c15",
      "--archie-backdrop": "#142c4855",
    },
  },
  {
    id: "paper-plum",
    modelId: "archie-paper-plum-1",
    relationshipPattern: "dotted",
    label: "Paper & Plum",
    scheme: "light",
    // Prototype [data-theme=paper] set.
    cssVars: {
      "--archie-paper": "#f3efec",
      "--archie-panel": "#fffdfb",
      "--archie-surface": "#f7f1ef",
      "--archie-hover": "#f3e1e9",
      "--archie-line": "#ddd0d4",
      "--archie-ink": "#30262a",
      "--archie-muted": "#66535d",
      "--archie-accent": "#8a3d60",
      "--archie-accent-hover": "#563744",
      "--archie-accent-ink": "#ffffff",
      "--archie-focus": "#85365a",
      "--archie-card": "#f7f1ef",
      "--archie-card-person": "#f3e1e9",
      "--archie-note-paper": "#f6e7d4",
      "--archie-warn": "#f8efd5",
      "--archie-danger": "#852e18",
      "--archie-backdrop": "#39202e55",
    },
  },
];

const preferenceKey = "archie.editor.theme";
export function preferredTheme(): Theme {
  try {
    const selected = localStorage.getItem(preferenceKey);
    return THEMES.find((theme) => theme.id === selected) ?? THEMES[0];
  } catch {
    return THEMES[0];
  }
}
export function rememberTheme(theme: Theme) {
  try {
    localStorage.setItem(preferenceKey, theme.id);
  } catch {
    /* Device storage is optional. */
  }
}
export function resolvedTheme(saved: Model["theme"], legacy: Theme) {
  return THEMES.find((theme) => theme.modelId === saved) ?? legacy;
}
