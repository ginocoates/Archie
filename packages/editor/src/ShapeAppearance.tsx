import { depictionBorders, type DepictionBorder, type DepictionIcon } from "@archie/model/context";
import { AppearanceColours } from "./AppearanceColours";
import { DepictionIconPicker } from "./DepictionIconPicker";

export type ShapeAppearanceValues = {
  fill: string | null;
  border: DepictionBorder | null;
  icon: DepictionIcon | null;
};

const optionLabel = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

export function ShapeAppearance({
  values,
  themeColour,
  instance,
  disabled,
  onChange,
}: {
  values: ShapeAppearanceValues;
  themeColour: string;
  instance: boolean;
  disabled: boolean;
  onChange: (values: ShapeAppearanceValues) => void;
}) {
  const colour = values.fill ?? themeColour;

  return (
    <section className="shape-appearance">
      <h3>Appearance</h3>
      <fieldset aria-label="Shape appearance" disabled={disabled}>
        <label className="appearance-theme-toggle">
          <input
            type="checkbox"
            checked={values.fill === null}
            onChange={(event) =>
              onChange({ ...values, fill: event.target.checked ? null : colour })
            }
          />
          Use theme colour
        </label>
        <AppearanceColours
          label="Fill colour"
          colour={colour}
          customColour={values.fill}
          onChoose={(fill) => onChange({ ...values, fill })}
        />
        {!instance && (
          <>
            <label>
              Border
              <select
                value={values.border ?? ""}
                onChange={(event) =>
                  onChange({
                    ...values,
                    border: (event.target.value || null) as ShapeAppearanceValues["border"],
                  })
                }
              >
                <option value="">Theme border</option>
                {depictionBorders.map((border) => (
                  <option key={border} value={border}>
                    {optionLabel[border]}
                  </option>
                ))}
              </select>
            </label>
            <DepictionIconPicker
              value={values.icon}
              onChoose={(icon) => onChange({ ...values, icon })}
            />
          </>
        )}
      </fieldset>
    </section>
  );
}
