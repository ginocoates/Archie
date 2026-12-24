import assert from "node:assert/strict";
import test from "node:test";
import { emptyView } from "@archie/editor/authority";
import { newModel } from "@archie/model/context";
import { AgentAccess } from "../src/agent/access";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

for (const change of ["edit", "disconnect"] as const) {
  test("an in-flight screenshot is not delivered after " + change, async () => {
    let view = { ...emptyView(), session: "a", model: newModel("Example") };
    const started = deferred<void>();
    const image = deferred<{ png: string; width: number; height: number }>();
    const access = new AgentAccess({
      read: () => view,
      approve: async () => true,
      initialModel: () => false,
      edit: () => {},
      changed: () => {},
      renderScreenshot: () => {
        started.resolve();
        return image.promise;
      },
    });
    access.observe(view);
    const generation = access.activate("a", "context")!;
    access.painted({
      session: "a",
      diagramId: "context",
      revision: 0,
      navigationGeneration: generation,
    });
    const peer = access.accept(() => {});
    await access.authorize(peer, "Screenshot client");
    const pending = access.request(
      peer,
      "archie_screenshot",
      { modelId: "a", diagramId: "context" },
      1,
    );
    await started.promise;
    if (change === "disconnect") access.disconnect(peer.id);
    else {
      view = { ...view, revision: 1 };
      access.observe(view);
    }
    image.resolve({ png: "test-payload", width: 1, height: 1 });
    await assert.rejects(pending, /not available|changed/i);
  });
}
