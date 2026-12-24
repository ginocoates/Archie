import type { Stamp } from "@archie/editor/authority";

export type FileRequest = { isCurrent(): boolean };
export type FilePublicationOwner = {
  /** Must hold before making any changes on disk. */
  canInstall(current: Stamp): boolean;
  /** An installed publication survives a transition fence, but never disposal or replacement. */
  canReport(current: Stamp): boolean;
};

export class FileSessionOwnership {
  private closed = false;
  private request: FileRequest | undefined;
  private generation = 0;

  get alive() {
    return !this.closed;
  }

  beginRequest() {
    const request: FileRequest = {
      isCurrent: () => this.alive && this.request === request,
    };
    this.request = request;
    return request;
  }

  /** Invalidate prepared writes and observation callbacks, not verified disk receipts. */
  fence() {
    this.generation++;
  }

  observation() {
    const generation = this.generation;
    return () => this.alive && this.generation === generation;
  }

  publication({ session }: Stamp): FilePublicationOwner {
    const inGeneration = this.observation();
    const canReport = (current: Stamp) => this.alive && current.session === session;
    return {
      canInstall: (current) => inGeneration() && canReport(current),
      canReport,
    };
  }

  dispose() {
    this.closed = true;
  }
}
