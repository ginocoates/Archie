import type { Point } from "@archie/model/context";

// Use browser client coordinates all the way from the trigger to the fixed menu.
// Navigator menus use the window; canvas menus also stay inside its visible area.
export function placeContextMenu(
  menu: HTMLElement,
  anchor: Point | null,
  canvas: HTMLElement | null,
) {
  let left = 0;
  let top = 0;
  let right = document.documentElement.clientWidth;
  let bottom = document.documentElement.clientHeight;
  for (const boundary of [canvas, canvas?.closest(".editor-layout")]) {
    if (!boundary) continue;
    const rect = boundary.getBoundingClientRect();
    left = Math.max(left, rect.left);
    top = Math.max(top, rect.top);
    right = Math.min(right, rect.right);
    bottom = Math.min(bottom, rect.bottom);
  }
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  menu.style.minWidth = `${Math.min(160, width)}px`;
  menu.style.maxWidth = `${width}px`;
  menu.style.maxHeight = `${height}px`;
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(left, Math.min(anchor?.x ?? left, right - box.width))}px`;
  menu.style.top = `${Math.max(top, Math.min(anchor?.y ?? top, bottom - box.height))}px`;
}
