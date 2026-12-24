import {
  relationshipLineStyles,
  type ArrowLayoutPatch,
  type RelationshipLineStyle,
} from "@archie/model/context";
import { AppearanceColours } from "./AppearanceColours";

export type ArrowAppearancePatch = Pick<ArrowLayoutPatch, "colour" | "lineStyle">;
const titles = { solid: "Solid", dashed: "Dashed", dotted: "Dotted" };

export function ArrowAppearance({
  colour,
  lineStyle,
  themeColour,
  onChange,
}: {
  colour: string | null;
  lineStyle: RelationshipLineStyle | null;
  themeColour: string;
  onChange: (patch: ArrowAppearancePatch) => void;
}) {
  return (
    <section className="shape-appearance">
      <h3>Appearance</h3>
      <fieldset aria-label="Arrow appearance">
        <label className="appearance-theme-toggle">
          <input
            type="checkbox"
            checked={colour === null}
            onChange={(event) => onChange({ colour: event.target.checked ? null : themeColour })}
          />
          Use theme colour
        </label>
        <AppearanceColours
          label="Line colour"
          colour={colour ?? themeColour}
          customColour={colour}
          onChoose={(next) => onChange({ colour: next })}
        />
        <label>
          Line style
          <select
            value={lineStyle ?? ""}
            onChange={(event) =>
              onChange({ lineStyle: (event.target.value || null) as RelationshipLineStyle | null })
            }
          >
            <option value="">Theme line</option>
            {relationshipLineStyles.map((style) => (
              <option key={style} value={style}>
                {titles[style]}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
    </section>
  );
}
