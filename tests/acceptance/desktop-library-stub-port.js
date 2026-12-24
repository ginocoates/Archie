// Stub EditorPort for the ticket #6 UI suite (plan R3, Task 5). Served by
// desktop-library-stub-fixture.mjs in front of the built desktop renderer, which
// reads window.archie exactly like the Electron preload does. The stub keeps
// state in the page: a fixed model, a fake binding, and a fake library store.
// window.__archie exposes the call log and store for assertions.
(() => {
  const model = {
    format: "archie-model",
    version: 1,
    theme: "archie-light-1",
    name: "Fixture",
    focalSystem: null,
    elements: [
      { id: "shopper", kind: "person", name: "Shopper", responsibility: "Browses the shop" },
      { id: "platform", kind: "system", name: "Order platform", responsibility: "Takes orders" },
    ],
    relationships: [{ id: "browse", source: "shopper", target: "platform", label: "Browses" }],
    diagrams: [
      {
        id: "context",
        kind: "context",
        title: "System context",
        placements: [
          { element: "shopper", x: 125, y: 275 },
          { element: "platform", x: 625, y: 275 },
        ],
        relationships: ["browse"],
      },
    ],
  };
  let view = {
    session: "stub-session",
    revision: 0,
    model,
    path: "/fixtures/Fixture.yaml",
    dirty: false,
    phase: "ready",
    switching: false,
    problem: null,
    message: "",
    undoLabel: null,
    redoLabel: null,
  };
  const listeners = new Set();
  const calls = [];
  // Controlled race replies (QA-05/06): holds.open / holds.forget capture the
  // resolver so a test can release a stale Open or Remove at a chosen moment;
  // faults.open rejects the next open outright.
  let held = null;
  const holds = { open: false, forget: false };
  const entries = [
    {
      path: "/fixtures/Order platform.yaml",
      name: "Order platform",
      savedAt: "2026-12-08T10:00:00.000Z",
    },
    {
      path: "/fixtures/Billing journey.yaml",
      name: "Billing journey",
      savedAt: "2026-12-01T10:00:00.000Z",
    },
  ];
  const notify = () => {
    for (const l of [...listeners]) l(structuredClone(view));
  };
  window.archie = {
    read: async () => structuredClone(view),
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    create: async (name) => {
      calls.push({ name: "create", args: [name] });
      view = { ...view, model: { ...model, name }, path: null, dirty: false };
      notify();
    },
    edit: async (stamp, intent) => {
      calls.push({ name: "edit", args: [stamp, intent] });
      if (intent.type === "editElement") {
        if (stamp.session !== view.session || stamp.revision !== view.revision)
          throw Error("The drawing changed.");
        view = {
          ...view,
          dirty: true,
          revision: view.revision + 1,
          model: {
            ...view.model,
            elements: view.model.elements.map((item) =>
              item.id === (intent.previousId ?? intent.element.id) ? intent.element : item,
            ),
          },
        };
        notify();
        return structuredClone(view);
      }
    },
    undo: async () => {
      calls.push({ name: "undo", args: [] });
    },
    redo: async () => {
      calls.push({ name: "redo", args: [] });
    },
    files: {
      open: async () => {
        calls.push({ name: "files.open", args: [] });
      },
      save: async (another) => {
        calls.push({ name: "files.save", args: [another === true] });
        if (another === true) {
          view = {
            ...view,
            path: "/fixtures/Save As target.yaml",
            dirty: false,
            phase: "ready",
          };
          notify();
        }
      },
      check: async () => {
        calls.push({ name: "files.check", args: [] });
      },
    },
    library: {
      list: async () => {
        calls.push({ name: "library.list", args: [] });
        // Plan R5 Task 2 failure contract: the suite injects rejections to
        // prove the menu reports the failure and offers recovery.
        if (faults.list) return Promise.reject(Error("Index unreadable (simulated)"));
        // The store result is captured before any injected latency, so a
        // stale reply carries the old contents and differs from a newer read
        // (ticket #6 review, stale-response case).
        const snapshot = entries.map((e) => ({ ...e }));
        if (slowList) await new Promise((r) => setTimeout(r, 400));
        return snapshot;
      },
      forget: async (path) => {
        calls.push({ name: "library.forget", args: [path] });
        if (faults.forget) return Promise.reject(Error("Index read-only (simulated)"));
        if (holds.forget) {
          // Controlled race (QA-06): the removal reply the suite holds. The
          // store mutation happens now; only the reply is delayed.
          const i = entries.findIndex((e) => e.path === path);
          if (i >= 0) entries.splice(i, 1);
          const remaining = entries.map((e) => ({ ...e }));
          return new Promise((resolve, reject) => {
            held = {
              resolve: () => resolve(remaining),
              reject: reject,
            };
          });
        }
        const i = entries.findIndex((e) => e.path === path);
        if (i >= 0) entries.splice(i, 1);
        return entries.map((e) => ({ ...e }));
      },
      open: async (path) => {
        calls.push({ name: "library.open", args: [path] });
        // Ticket #6 R4/QA-07: a missing file is the recovery story — the
        // session reports the attempted path via problem "open" and keeps
        // the model. The Lead-owned session sets view.message to
        // "Could not open file. File not found: " plus the exact requested
        // path and the promise rejects with Error("File not found: " +
        // path); the stub mirrors that contract so the rendered banner shows
        // the attempted path and the removal route.
        if (path === "/fixtures/Missing.yaml") {
          view = {
            ...view,
            problem: "open",
            message: "Could not open file. File not found: " + path,
          };
          notify();
          return Promise.reject(Error("File not found: " + path));
        }
        if (path === "/fixtures/Gone Folder/Gone Model.yaml") {
          // QA-07 missing-parent case: the real session's raw ENOENT error
          // names the parent folder; the rendered banner must still offer
          // the attempted filename and the removal route.
          view = {
            ...view,
            problem: "open",
            message: "Could not open file. File not found: " + path,
          };
          notify();
          return Promise.reject(Error("File not found: " + path));
        }
        if (holds.open || faults.open) {
          // Controlled race (QA-05): the reply the suite holds or fails.
          if (faults.open) return Promise.reject(Error("open failed (simulated)"));
          return new Promise((resolve, reject) => {
            held = {
              resolve: resolve,
              reject: reject,
            };
          });
        }
        return true;
      },
    },
  };
  // startScreen() simulates a fresh launch with no drawing active (plan R4
  // G5): the start screen must still render the File menu with Open Recent.
  // faults/slowList inject deterministic rejections and latency for the R5
  // failure-contract cases; setSwitching() pins the real busy state.
  const faults = { list: false, forget: false, open: false };
  let slowList = false;
  window.__archie = {
    calls,
    entries,
    faults,
    holds,
    releaseOpen: (v) => {
      const h = held;
      held = null;
      holds.open = false;
      h?.resolve(v);
    },
    rejectOpen: (e) => {
      const h = held;
      held = null;
      holds.open = false;
      h?.reject(e instanceof Error ? e : Error(String(e)));
    },
    releaseForget: () => {
      const h = held;
      held = null;
      holds.forget = false;
      h?.resolve(true);
    },
    setSlowList: (on) => {
      slowList = on;
    },
    setSwitching: (on) => {
      view = { ...view, switching: on };
      notify();
    },
    startScreen: () => {
      view = { ...view, model: null, path: null, dirty: false, problem: null, message: "" };
      notify();
    },
  };
})();
