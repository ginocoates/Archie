# Author a UML sequence

Use `archie_create_sequence` for a lifeline-based interaction. Numbered dynamic
diagrams use their existing interactions; do not insert sequence items into them.

1. Place existing participants with `archie_place_sequence_participant` using
   their element IDs. A person is rendered as an actor. Keep instance and class
   names explicit when useful, for example `cart : Cart`.
2. Append messages in their intended reading order with `archie_add_sequence_message`.
   Send `source`, `target`, `label`, and `messageKind`. Explicit types are
   `sync`, `async`, `reply`, `self`, `create`, `destroy`, `found`, and `lost`.
   For self, found and lost, provide the one known lifeline ID in both endpoint
   fields. Found and lost can optionally connect at a previously placed gate
   using its `gateId`. Without a gate, the unknown end is drawn as an external
   endpoint; do not create a fake participant for it. Enter a guard as
   `guard: "inStock"` rather than including brackets in the label.
3. Use `archie_set_sequence_frame` with `visible: true` for the outer `sd` frame.
   Place annotations using `archie_add_sequence_item` and the live tool schema.
   Anchor an activation to a `participant`, `startStep` and `endStep` where
   possible, rather than estimating its height from a screenshot. Use
   `fragment` with `operator` and ordered `guards` for a guarded region;
   `region` renders as UML `critical`. Use `reference` with another sequence's
   diagram ID to identify the target. Use `duration` for an interval, `time`
   for a point, or `note` for free text.
4. Reuse the ID the tool returns. Edit a message with
   `archie_set_step_properties`, or an annotation with
   `archie_edit_sequence_item`. Pass `null` only to clear an optional field.
   Use `archie_remove_sequence_item` to remove the annotation without deleting
   a participant. Include the fresh drawing stamp and request ID where the
   tool schema requires them. For related edits, use the skill's batch workflow
   and follow the tool's returned identities instead of guessing IDs.
5. Inspect the drawing and open its MCP screenshot. Check top-to-bottom message
   order, correct arrowheads, created and terminated lifelines, the space for
   self loops, operand labels, and the location of gates and notes. Fix overlaps
   before saying the diagram is complete.

Example: Cart sends a synchronous `quote` to Pricing; Pricing sends a `reply`
named `total` back. Anchor Pricing's activation from the request step to the
reply step. Add a later `async` message from Cart to Analytics for `PriceViewed`.
The notification is not part of Pricing's activation and has no required reply.

Notation reference: [OMG UML 2.5.1, §17 Interactions](https://www.omg.org/spec/UML/2.5.1/PDF).
