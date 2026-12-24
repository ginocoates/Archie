import { createHash } from "node:crypto";
import { publish, inspect, type Checkpoint } from "../src/files";
import { newModel, applyIntent } from "@archie/model/context";
import { encodeModel } from "@archie/model/portable";
async function run() {
  const [target, locks, mode, fault, label] = process.argv.slice(2);
  const model = applyIntent(newModel(label), {
    type: "addElement",
    diagramId: "context",
    element: { id: "person", kind: "person", name: label, responsibility: "Handles requests" },
    focal: false,
    position: { x: 308, y: 125 },
  });
  const bytes = encodeModel(model);
  const expectedDigest = createHash("sha256").update(bytes).digest("hex");
  await publish({
    target,
    locks,
    bytes,
    baseline: mode === "bound" ? await inspect(target) : null,
    current: () => true,
    onCommit: () => {},
    checkpoint: async (p) => {
      if (p === (fault as Checkpoint)) {
        process.send?.({ checkpoint: p, expectedDigest });
        await new Promise<void>(() => {});
      }
    },
  });
}
void run().then(
  () => process.exit(0),
  () => process.exit(1),
);
