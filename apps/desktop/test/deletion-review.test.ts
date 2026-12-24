import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { emptyView } from "@archie/editor/authority";
import { DeletionReviews } from "@archie/editor/deletion-review";
import { decodeModel } from "@archie/model/portable";

function setup() {
  let id = 0;
  const service = new DeletionReviews(() => "review-" + ++id);
  const model = decodeModel(
    readFileSync(new URL("../../../tests/acceptance/model-deletion.yaml", import.meta.url)),
  );
  const view = { ...emptyView(), model, session: "file-a", revision: 7 };
  const stamp = { session: view.session, revision: view.revision };
  service.activate(view, "Alice", view.session, "context");
  return { service, view, model, stamp };
}

test("only the reviewing actor can consume an exact current review once", () => {
  const { service, view, model, stamp } = setup();
  const review = service.preview(view, "Alice", stamp, "context", "system-b");
  service.activate(view, "Bob", view.session, "context");
  assert.throws(() => service.confirm(view, "Bob", review.token), /fresh review/i);
  const accepted = service.confirm(view, "Alice", review.token);
  assert.equal(accepted.model.focalSystem, null);
  assert.equal(view.model, model);
  assert.throws(() => service.confirm(view, "Alice", review.token), /fresh review/i);
});

test("same-revision navigation revokes the old scope; echoing its token cannot confirm", () => {
  const { service, view, stamp } = setup();
  const review = service.preview(view, "Alice", stamp, "context", "system-b");
  service.activate(view, "Alice", view.session, "view-a");
  assert.throws(() => service.confirm(view, "Alice", review.token), /fresh review/i);
  assert.throws(
    () => service.preview(view, "Alice", stamp, "context", "system-b"),
    /active drawing/i,
  );
  assert.ok(service.preview(view, "Alice", stamp, "view-a", "app-b").token);
});

test("cancelling, replacing, importing, or editing makes the old review unusable", () => {
  const { service, view, stamp } = setup();
  const preview = () => service.preview(view, "Alice", stamp, "context", "system-b");
  const cancelled = preview();
  service.cancel("Alice", cancelled.token);
  assert.throws(() => service.confirm(view, "Alice", cancelled.token), /fresh review/i);
  const replaced = preview();
  const latest = preview();
  assert.throws(() => service.confirm(view, "Alice", replaced.token), /fresh review/i);
  assert.throws(
    () => service.confirm({ ...view, revision: view.revision + 1 }, "Alice", latest.token),
    /changed/i,
  );
  const priorFile = preview();
  assert.throws(
    () => service.confirm({ ...view, session: "file-b" }, "Alice", priorFile.token),
    /changed/i,
  );
});

test("confirmation rejects a changed impact even if an out-of-band update reused the revision", () => {
  const { service, view, stamp } = setup();
  const review = service.preview(view, "Alice", stamp, "context", "system-b");
  const changed = structuredClone(view);
  changed.model.diagrams.find((drawing) => drawing.id === "view-a")!.steps![0].label =
    "Different input";
  assert.throws(() => service.confirm(changed, "Alice", review.token), /impact changed/i);
});
