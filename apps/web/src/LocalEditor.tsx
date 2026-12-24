"use client";
import { useEffect, useState } from "react";
import { ContextEditor } from "@archie/editor/context";
import { BrowserAuthority } from "./client";
export default function LocalEditor() {
  const [port, set] = useState<BrowserAuthority | null>(null);
  useEffect(() => {
    const p = new BrowserAuthority(
      new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" }),
      true,
    );
    let active = true;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    const off = p.subscribe(() => {
      window.removeEventListener("beforeunload", guard);
      if (p.unloadProtected) window.addEventListener("beforeunload", guard);
    });
    void p.restoreBrowserModel().then(() => {
      if (active) set(p);
    });
    return () => {
      active = false;
      off();
      window.removeEventListener("beforeunload", guard);
      p.close();
    };
  }, []);
  return port ? <ContextEditor port={port} /> : <main aria-busy="true">Opening Archie…</main>;
}
