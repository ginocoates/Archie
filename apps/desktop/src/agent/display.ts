import { randomUUID } from "node:crypto";
import type {
  LocalAgentFrame,
  LocalAgentRoute,
  LocalAgentRouteProof,
} from "@archie/editor/authority";

type Route = LocalAgentRoute & { peerId: string; claimed: boolean; committed: boolean };

export class AgentDisplay {
  diagram: string | null = null;
  generation = 0;
  private humanTarget: string | null = null;
  private route: Route | null = null;

  reset() {
    this.generation++;
    this.diagram = null;
    this.humanTarget = null;
    this.route = null;
  }

  cancelRoute() {
    if (!this.route) return false;
    this.generation++;
    this.route = null;
    return true;
  }

  advanceControl() {
    this.cancelRoute();
    this.generation++;
  }

  human(target: string) {
    if (target === this.diagram && !this.route) return false;
    this.generation++;
    this.route = null;
    this.humanTarget = target === this.diagram ? null : target;
    if (this.humanTarget) this.diagram = null;
    return true;
  }

  offer(peerId: string, session: string, from: string, target: string) {
    if (this.route || this.humanTarget || from !== this.diagram) return false;
    if (from === target) return true;
    this.generation++;
    this.route = {
      token: randomUUID(),
      peerId,
      session,
      from,
      target,
      claimed: false,
      committed: false,
    };
    return true;
  }

  pending() {
    if (!this.route) return null;
    const { token, session, from, target } = this.route;
    return { token, session, from, target };
  }

  pendingPeer() {
    return this.route?.peerId ?? null;
  }

  claim(input: LocalAgentRoute) {
    const route = this.route;
    if (
      !route ||
      route.claimed ||
      this.diagram !== route.from ||
      route.token !== input.token ||
      route.session !== input.session ||
      route.from !== input.from ||
      route.target !== input.target
    )
      return false;
    route.claimed = true;
    return true;
  }

  commit(input: LocalAgentRoute): LocalAgentRouteProof | null {
    const route = this.route;
    if (
      !route ||
      !route.claimed ||
      route.committed ||
      this.diagram !== route.from ||
      route.token !== input.token ||
      route.session !== input.session ||
      route.from !== input.from ||
      route.target !== input.target
    )
      return null;
    route.committed = true;
    return { token: route.token, generation: this.generation };
  }

  activate(diagram: string, proof?: LocalAgentRouteProof) {
    const route = this.route;
    if (proof) {
      if (
        !route?.committed ||
        route.target !== diagram ||
        route.token !== proof.token ||
        this.generation !== proof.generation
      )
        return null;
      this.route = null;
      this.diagram = diagram;
      return { peerId: route.peerId };
    }
    if (this.humanTarget) {
      if (this.humanTarget !== diagram) return null;
      this.humanTarget = null;
      this.diagram = diagram;
      return { peerId: null };
    }
    // Initial mount or known fallback after deleting the active drawing.
    // Every other change requires a human intent or an agent commit proof.
    if (!this.diagram && !route) {
      this.generation++;
      this.diagram = diagram;
      return { peerId: null };
    }
    if (this.diagram !== diagram) return null;
    return { peerId: null };
  }
}

export class AgentFrames {
  private frame: LocalAgentFrame | null = null;
  private readonly watchers = new Set<() => void>();

  seen(frame: LocalAgentFrame) {
    this.frame = frame;
    this.changed();
  }

  changed() {
    for (const watch of this.watchers) watch();
  }

  wait(expected: LocalAgentFrame, current: () => boolean, timeout = 1800, ready = () => true) {
    return new Promise<boolean>((resolve) => {
      const finish = (value: boolean) => {
        clearTimeout(timer);
        this.watchers.delete(check);
        resolve(value);
      };
      const check = () => {
        if (!current()) return finish(false);
        const frame = this.frame;
        if (
          frame?.session === expected.session &&
          frame.diagramId === expected.diagramId &&
          frame.navigationGeneration === expected.navigationGeneration
        ) {
          if (frame.revision === expected.revision && ready()) finish(true);
          else if (frame.revision > expected.revision) finish(false);
        }
      };
      const timer = setTimeout(() => finish(false), timeout);
      this.watchers.add(check);
      check();
    });
  }
}
