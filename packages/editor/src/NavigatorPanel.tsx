import type { Dispatch, SetStateAction } from "react";
import type { Model } from "@archie/model/context";
import {
  NavigatorTree,
  type NavigatorEntryMenu,
  type NavigatorReveal,
  type NavigatorPlacement,
} from "./NavigatorTree";

// One navigator, two consumers: the wide-mode right dock and the narrow-mode
// "Drawings" dialog — both show the same view tree (review M5).
export function NavigatorPanel({
  model,
  current,
  selectedElementId,
  selectedGroup,
  reveal,
  expanded,
  setExpanded,
  onSelect,
  onSelectElement,
  onOpenElement,
  onEntryMenu,
  placement,
}: {
  model: Model;
  current: string;
  selectedElementId: string | null;
  selectedGroup?: readonly string[];
  reveal?: NavigatorReveal | null;
  expanded: ReadonlySet<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  onSelect: (id: string) => void;
  onSelectElement: (elementId: string) => void;
  onOpenElement: (elementId: string) => void;
  placement?: NavigatorPlacement;
  /** Actions for an actual diagram entry or its owner branch. */
  onEntryMenu?: NavigatorEntryMenu;
}) {
  return (
    <NavigatorTree
      model={model}
      currentDiagramId={current}
      selectedElementId={selectedElementId}
      selectedGroup={selectedGroup}
      reveal={reveal}
      expanded={expanded}
      setExpanded={setExpanded}
      onNavigate={onSelect}
      onSelectElement={onSelectElement}
      onOpenElement={onOpenElement}
      onEntryMenu={onEntryMenu}
      placement={placement}
    />
  );
}
