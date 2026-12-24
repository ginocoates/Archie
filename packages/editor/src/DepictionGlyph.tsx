import { createElement } from "react";
import type { DepictionIcon } from "@archie/model/context";
import { depictionIconCatalogue } from "./depiction-icons";

export function DepictionGlyph({
  icon,
  size = 24,
  stroke = "currentColor",
}: {
  icon: DepictionIcon;
  size?: number;
  stroke?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {depictionIconCatalogue[icon][2].map(([tag, attributes], index) =>
        createElement(tag, { ...attributes, key: index }),
      )}
    </svg>
  );
}
