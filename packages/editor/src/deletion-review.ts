import { prepareModelDeletion, type DeletionImpact } from "@archie/model/deletion";
import { requireCurrent, type Stamp, type View } from "./authority";

export type DeletionPreview = { token: string; impact: DeletionImpact };
type Active = { session: string; diagram: string };
type Reviewed = {
  stamp: Stamp;
  diagram: string;
  element: string;
  token: string;
  impactKey: string;
};

/** Lives beside the model authority, never in a renderer or a saved model. */
export class DeletionReviews {
  private readonly active = new Map<string, Active>();
  private readonly reviews = new Map<string, Reviewed>();

  constructor(private readonly token: () => string) {}

  activate(view: View, actor: string, session: string, diagram: string) {
    if (
      view.switching ||
      view.session !== session ||
      !view.model?.diagrams.some((item) => item.id === diagram)
    )
      throw Error("The active drawing changed.");
    const prior = this.active.get(actor);
    if (prior?.session !== session || prior.diagram !== diagram) this.reviews.delete(actor);
    this.active.set(actor, { session, diagram });
  }

  preview(
    view: View,
    actor: string,
    stamp: Stamp,
    diagram: string,
    element: string,
  ): DeletionPreview {
    requireCurrent(view, stamp);
    this.requireScope(actor, stamp.session, diagram);
    const { impact } = prepareModelDeletion(view.model!, diagram, element);
    const token = this.token();
    this.reviews.set(actor, {
      stamp: { ...stamp },
      diagram,
      element,
      token,
      impactKey: JSON.stringify(impact),
    });
    return { token, impact };
  }

  cancel(actor: string, token: string) {
    if (this.reviews.get(actor)?.token === token) this.reviews.delete(actor);
  }

  release(actor: string) {
    this.active.delete(actor);
    this.reviews.delete(actor);
  }

  confirm(view: View, actor: string, token: string) {
    const review = this.reviews.get(actor);
    if (!review || review.token !== token) throw Error("Open a fresh review before deleting.");
    // Once this exact ticket is used, even a stale request cannot replay it.
    this.reviews.delete(actor);
    requireCurrent(view, review.stamp);
    this.requireScope(actor, review.stamp.session, review.diagram);
    const plan = prepareModelDeletion(view.model!, review.diagram, review.element);
    if (JSON.stringify(plan.impact) !== review.impactKey)
      throw Error("The impact changed. Open a fresh review.");
    return plan;
  }

  private requireScope(actor: string, session: string, diagram: string) {
    const active = this.active.get(actor);
    if (active?.session !== session || active.diagram !== diagram)
      throw Error("Review deletion on the active drawing.");
  }
}
