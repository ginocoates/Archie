import type { BrowserSave, View } from "@archie/editor/authority";
import { checkpointDocument, type BrowserDocument } from "./browser-documents";

export const browserModelParameter = "browserModel";

type Work = {
  id: string;
  document?: BrowserDocument;
  revision: number;
  status: BrowserSave;
  queued: Promise<void>;
};

export class BrowserRecovery {
  private current?: Work;
  private closed = false;
  private startupProblem?: string;

  constructor(private readonly publish: () => void) {}

  get status(): BrowserSave | undefined {
    return (
      this.current?.status ??
      (this.startupProblem ? { state: "failed", message: this.startupProblem } : undefined)
    );
  }

  failToRestore(message: string) {
    this.startupProblem = message;
    this.publish();
  }

  close() {
    this.closed = true;
  }

  accepted(view: View, previous: View, reopened?: BrowserDocument) {
    if (!view.model) return;
    if (view.session !== previous.session) {
      this.startupProblem = undefined;
      const work: Work = {
        id: reopened?.id ?? crypto.randomUUID(),
        document: reopened,
        revision: -1,
        status: { state: "pending" },
        queued: Promise.resolve(),
      };
      this.current = work;
      if (reopened) {
        work.revision = view.revision;
        this.saved(work, reopened);
        return;
      }
    }
    if (view.revision !== previous.revision || view.session !== previous.session) this.save(view);
  }

  save(view: View) {
    const work = this.current;
    const { model, revision } = view;
    if (!work || !model || (work.revision === revision && work.status.state !== "failed")) return;
    work.revision = revision;
    work.status = { state: "pending" };
    const pending = work.queued.then(async () => {
      // Every job sees the last committed base for this same editor session.
      // A later UI edit or activation cannot change which model this job owns.
      const previousId = work.id;
      const saved = await checkpointDocument(work.id, work.document, model);
      work.id = saved.id;
      work.document = saved;
      if (this.current === work && previousId !== saved.id) this.remember(work);
      if (work.revision === revision) this.saved(work, saved);
    });
    work.queued = pending
      .catch(() => {
        if (work.revision === revision)
          work.status = {
            state: "failed",
            message:
              "This version couldn't be saved in the browser. Keep this tab open or export a YAML copy.",
          };
      })
      .finally(() => {
        if (!this.closed && this.current === work) this.publish();
      });
  }

  private saved(work: Work, saved: BrowserDocument) {
    work.status = saved.forkedFrom
      ? {
          state: "saved",
          message: "Recovered copy in this browser. The other version was kept.",
        }
      : { state: "saved" };
    this.remember(work);
  }

  private remember(work: Work) {
    if (this.closed || this.current !== work) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(browserModelParameter, work.id);
      window.history.replaceState(window.history.state, "", url);
    } catch {
      // The durable model remains available through the browser model list.
    }
  }
}
