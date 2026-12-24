import { useEffect, useRef, type MouseEventHandler, type ReactNode } from "react";

export function Modal({
  title,
  children,
  onCancel,
  fileAlert = false,
  onContextMenu,
}: {
  title: string;
  children: ReactNode;
  onCancel: () => void;
  onContextMenu?: MouseEventHandler<HTMLDialogElement>;
  // File-problem alerts render as a .file-alert alertdialog; every other
  // modal (including the Create model form) keeps plain dialog semantics.
  fileAlert?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-modal-initial-focus]")?.focus({ preventScroll: true });
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={fileAlert ? "file-alert" : undefined}
      role={fileAlert ? "alertdialog" : undefined}
      onContextMenu={onContextMenu}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
