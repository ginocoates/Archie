---
name: archie-modelling
description: "Use when creating, extending, or reviewing an Archie architecture model: C4 context, containers, components, code, landscapes, dynamic diagrams, or deployments. Do not use for changing Archie source code, prose-only architecture work, or other diagram tools."
---

# Model architecture in Archie

Load the [`c4-modelling` skill](../c4-modelling/SKILL.md) before choosing or reviewing C4 views. Use its bundled references for diagram types, abstraction and relationship decisions, and the modelling FAQ. If the skill is not discovered automatically, open the linked local `SKILL.md`. Use this Archie skill for the MCP workflow and Archie-specific scope: complete C1–C3 for a full system model; ask about C4 code only if it has not already been specified.

**Start here:** Confirm the intended model, the drawings in scope, and what evidence is available. Model a system through C3; stay within scope for a specific drawing edit. Use code and configuration for current behaviour, requirements for proposals, and label the difference.

- **Open model:** [Connect to Archie Desktop](#connect-to-archie-desktop), then [work in the live model](#work-in-the-live-model).
- **Offline copy:** [Choose the editing surface](#choose-the-editing-surface) and follow the portable file reference.
- **Missing relationships:** [Draw relationships again at the child level](#draw-relationships-again-at-the-child-level).

## Choose the editing surface

Use MCP for an open model. If MCP is unavailable or the user asks for a manual edit, see the [portable file-format reference](references/archie-file-format.md) for the schema map, working YAML and validation command. With permission, edit an offline copy and verify it before handing it back. Do not edit a file open in Archie or bypass its consent, save, or recovery controls.

## Connect to Archie Desktop

1. **Check the host.** Open the intended model in Archie Desktop. Its local listener starts with the app, but opening the editor does not register MCP tools with the agent. The agent's MCP host must be able to launch a local executable on the same machine and under the same user account as Archie. The browser edition has no MCP server. A cloud-only host cannot attach to the desktop listener.
2. **Discover or register.** If the session already exposes `archie_inspect`, use that connection. If not, check whether the host supports local **stdio MCP servers**. Register a server named `archie` using the actual installed executable and the argument `--archie-mcp`. The host launches this adapter as a subprocess and keeps its stdin and stdout open. Starting the adapter in a separate Terminal does not attach it to an agent session. If the host cannot register it from this session, give the user the settings below and ask them to add the server in their client, then reload the connections or start a new session.

   Example for a macOS install in Applications, for clients that accept an `mcpServers` JSON configuration:

   ```json
   {
     "mcpServers": {
       "archie": {
         "command": "/Applications/Archie.app/Contents/MacOS/Archie",
         "args": ["--archie-mcp"]
       }
     }
   }
   ```

   In a form-based client, enter the executable as **Command** and `--archie-mcp` as the first **Argument**. Use the real executable path, not the app bundle, a browser URL, or a shell command. If Archie Desktop was started with a custom Electron profile, add `--user-data-dir=/absolute/path` as a second argument, using the same profile path.

3. **Approve and verify.** When the client connects, Archie asks the user to approve access to the named open model. Do not approve the prompt for them. Archie follows the first connected agent by default; it does not give additional agents navigation control. Start a normal agent turn that calls `archie_inspect` with no arguments. Once the user approves that connection, check the returned model and active drawing before editing. In Codex, `/mcp` can open a temporary connection to list tools and close it after approval. Do not use that screen to verify or keep a modelling session connected. If no model is open, proceed to creation only if inspection returns `canCreate: true` and the user requested a new model.

| Symptom                                                                     | Check                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approval succeeded but Codex disconnected after `/mcp`                      | Ask Codex in a normal turn to call `archie_inspect` without editing. Approve that connection if prompted. Verify the returned model and drawing.                                                                                                                                                                                                                                                                                |
| No Archie tools after reload                                                | Confirm this session's host loaded the stdio server and can launch the executable. Check the client's MCP startup error before assuming Archie is unavailable.                                                                                                                                                                                                                                                                  |
| Adapter says “Open the Archie desktop app before connecting a local agent.” | Confirm Archie Desktop is running on the same machine and account and that the adapter uses the same profile.                                                                                                                                                                                                                                                                                                                   |
| **The architect is controlling navigation**                                 | Inspect again and check navigation state. After **Take over** or manual navigation, ask the user to turn on **Follow** for this connection or return to the parked drawing. **Resume** permits one return to that drawing; it does not allow general navigation. If Follow should already be on, check the connected desktop build and which agent it is following. Do not retry the refused request or try to bypass the gate. |
| Access refused or wrong model                                               | Stop editing. Ask the user to select the intended model and approve a fresh connection.                                                                                                                                                                                                                                                                                                                                         |
| Live read returns “Transport closed”                                        | Reconnect before retrying. In Codex, start a fresh thread with a read-only `archie_inspect` turn; `/mcp` does not reconnect the old thread. Verify the returned model before editing.                                                                                                                                                                                                                                           |
| Local stdio unavailable                                                     | Explain the blocker and ask the user to use a client running on the same machine as Archie Desktop. Do not claim edits or write directly to a live model file.                                                                                                                                                                                                                                                                  |

## Model a system through C3

1. Build **C1 system context** around the focal system. Show its users and directly interacting systems.
2. Build **C2 containers** for the focal system. Show applications, data stores and their interactions.
3. Build **C3 components** for each applicable application container. Use the evidence to identify cohesive responsibilities and their interactions. Document which containers could not be decomposed or did not warrant it, and why. Do not count an empty child drawing as modelled.
4. If the user has not specified whether to include **C4 code diagrams**, ask whether they want that level. Continue C1–C3 while waiting. Include C4 if already requested; omit it if declined.

Model as far as the evidence and tools allow. Record missing evidence, unsupported operations, and views you could not populate. Do not invent components, symbols, or dependencies to fill a diagram. Mark proposed design choices as proposals.

## Draw relationships again at the child level

Parent arrows are summaries, not inherited canvas objects. At each drill-down in scope (C1 → C2 → C3 → C4), inspect the immediate parent drawing and the child. Review the parent arrows touching the drilled element **and** dependencies among the parts inside it. An empty arrow list is a starting point, not evidence that the parts do not interact.

1. **Trace the evidence.** Follow source calls, imports, implemented interfaces, dependency wiring, and reads or writes relevant to the drawing. For each parent arrow that the child view should explain, find which child part actually sends or receives it. At code level, use the actual functions, classes, interfaces or tables. Check for existing child arrows before creating duplicates. Do not ask the architect to name endpoints that the available source establishes.
2. **Draw separately on the child.** Activate the child drawing, inspect it, and use `archie_add_relationship` with real element IDs. Connect local parts to each other and, where the evidence calls for it, connect a local part to the eligible immediate-parent shape outside the boundary. Keep the observed direction. The arrow does not need a parent link to appear. Link it only if it explains a specific parent summary and passes the zoom-out check below. Do not copy the summary arrow itself or draw a speculative arrow just to fill a view.
3. **Verify or explain omissions.** Inspect the child’s arrows and confirm the endpoints, labels and any parent links. Review its screenshot and adjust a one-row layout only if it obscures the flow, labels or arrowheads. A drawing can stay arrow-free when the source supports that; say why. If evidence is missing, state the particular relationship you could not establish and continue the others. Ask only for information you cannot obtain from the available source or records.

### When to link a child arrow to a parent summary

**Zoom-out check:** Compare the child arrow with an arrow on the **immediate parent drawing**, not an earlier ancestor. Replace each endpoint owned by the child drawing with the element you drilled into. Keep any contextual endpoint from the parent drawing unchanged. Compare **source to source** and **target to target**. Link only when both match and the child arrow actually explains that summary. Never reverse a real arrow just to make a link fit.

Suppose the container drawing shows **Orders API → Orders database: Writes orders**. You drill into **Orders API**. **Order repository** and **Order validator** are its components; **Orders database** and **Audit service** are contextual shapes.

| Arrow on the child drawing                                     | Read it one level up         | Link to “Writes orders”?                                                                                    |
| -------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Order repository → Orders database: Inserts order rows         | Orders API → Orders database | **Yes.** Same source, target and direction; the insert explains the summary.                                |
| Orders database → Order repository: Sends change notifications | Orders database → Orders API | **No.** Reversed direction. Draw it if supported; link only to a matching incoming summary if there is one. |
| Order repository → Audit service: Sends audit event            | Orders API → Audit service   | **No.** Different target. Draw it without this link.                                                        |
| Order validator → Order repository: Passes the validated order | Orders API → Orders API      | **No.** This is an internal call; draw it unlinked.                                                         |
| Order repository → Orders database: Reads report history       | Orders API → Orders database | **No.** Same endpoints and direction, but reading reports does not explain writing orders.                  |

On the repository’s code drawing, `saveOrder() → Orders database` can link to **Order repository → Orders database: Inserts order rows** on the component drawing, not directly to the container summary. The function is the source you draw; the repository is its owner one level up.

Set `parentArrowId` when creating a linked arrow. To add or remove the link later, use `archie_set_relationship_properties` with `patch.parentArrowId` (arrow ID to link, `null` to unlink). If the check fails or there is no matching summary, **draw the accurate child arrow without a link**. Do not invent a parent summary just to link it.

## Choose the drawing

| Reader's question                                          | Archie drawing | What to depict                                                                                                                                                                                                                                  |
| ---------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who uses this system and what does it depend on?           | System context | One focal software system, people in relevant roles, and directly interacting external systems.                                                                                                                                                 |
| What executes or stores data inside this system?           | Container      | Applications and data stores, their responsibilities and known technologies, and directly connected neighbours. A browser application and its API are distinct containers even if shipped together. Put hosts and replica counts in deployment. |
| How is one application's behaviour divided?                | Component      | Cohesive responsibilities and interfaces inside one container. A folder alone is not a component. Connect directly relevant collaborators.                                                                                                      |
| How does this particular component work?                   | Code           | Real classes, interfaces, functions, types, or tables and keys. Include signatures or attributes where useful. Don't make a class to represent a function.                                                                                      |
| Which software systems participate across an organisation? | Landscape      | Reuse system identities and show their relevant relationships without picking a focal system.                                                                                                                                                   |
| What happens in one scenario, and in what order?           | Sequence       | Reuse participants from the static model. Label scenario-specific messages and check their order.                                                                                                                                               |
| What runs where in one environment?                        | Deployment     | Name the environment, nest hosts or execution nodes, and place instances of existing containers with the verified count.                                                                                                                        |

A repository or team does not by itself define a system boundary. Name a queue or topic when its identity or ownership matters; otherwise the mechanism can go on the relationship. When documentation explains an algorithm, include a supporting flowchart even for a single path. Show the inputs, ordered steps, outcomes, and any branches or loops. Verify it against the behaviour and use a supported diagram tool; don't substitute a C4 sequence for a flowchart.

## Work in the live model

1. Start from the model validated at connection. Use the current session’s tool schemas as the contract. If creation is authorised, run `archie_create_model` with the inspection ID and name, not the drawing fields below. Never switch, create, or overwrite a model merely to get a working connection.
2. Read the `diagrams` list and resolve the target by kind and `scope.element`. `archie_inspect_diagram` takes `modelId` and `diagramId` and returns the drawing, owner, elements, and relationships without navigation. Opening a drawing for editing is separate. The server creates child records when the owning elements are authored; use those returned records, not invented IDs.
3. Navigate using `archie_activate_diagram` with `targetDiagramId` and the **current** active drawing fields below, while Archie is following this connection or the architect has authorised a one-shot **Resume** to that target. The architect can also select a drawing in the UI. After navigation, inspect the new active drawing before editing. If the user takes over or changes drawings, stop authoring until the user enables Follow for this connection or the connection is no longer parked. A human-selected drawing can be visible while editing is still paused. Reconnecting to a different model requires fresh approval.
4. For each new edit, copy `modelId`, `activeDrawing.id` as `diagramId`, `inspectionId`, `revision`, and `navigationGeneration` from a fresh `archie_inspect` on this connection. Supply a distinct `requestId` for each intended change. Do not reuse a previous edit's stamp or application request ID for another change.

Position cards with room for labels, arrowheads and scope boundaries. Preserve deliberate layout. Give each card a name, responsibility and known technology. Name relationships as “source does something to target” and record the protocol when known. Leave unknown protocols blank.

If a response is lost, check current state: either find the intended edit, or retry the identical request (same ID and arguments) while the original scope still permits it. Do not refresh the stamp and resend as a new edit before checking for duplicates. On stale drawing or revision errors, inspect again, confirm the same drawing and intended edit, then issue a new request only if it is still needed. If the model is different or the connection closed, stop. An historical receipt may acknowledge an edit without showing it on the current canvas; read the recorded drawing and use `presented` and `saved` rather than inferring them from success.

## Apply several edits to one drawing

Use `archie_apply_batch` to build a drawing in one pass. Activate the approved drawing, call `archie_inspect` once, then supply that stamp, a new `requestId`, and 1–32 ordered `operations`. Each operation names a supported drawing authoring tool or property setter and supplies its tool-specific `arguments` without scope or request fields. Use `as` to name a newly created ID, then use `"$alias"` in a later operation's ID field.

For example, these operations create and connect two cards on the active context drawing:

```json
[
  {
    "tool": "archie_add_person",
    "arguments": { "name": "Patron", "x": 100, "y": 100 },
    "as": "patron"
  },
  {
    "tool": "archie_add_system",
    "arguments": { "name": "Library Reservations", "x": 350, "y": 100, "focal": true },
    "as": "library"
  },
  {
    "tool": "archie_add_relationship",
    "arguments": { "source": "$patron", "target": "$library", "label": "Reserves books" }
  }
]
```

The batch gives one Undo entry and one presentation receipt. If any operation fails, none are written. Read back the drawing; get a fresh inspection before another batch. Do not batch file operations, navigation, root drawing creation, or reviewed deletion. For C1–C3, batch each drawing separately, then navigate and inspect again. The optional C4 decision does not block those batches.

## Update existing properties

1. Discover the property tools through the current session's tool list. Read model-level settings with `archie_inspect` and existing drawing objects with `archie_inspect_diagram`. The latter can read an inactive drawing, but does not give permission to edit it. Activate it and get a fresh inspection before writing.
2. Choose the setter for the object below. Use its live schema for editable fields, value types, and target ID. Include the current drawing and model stamp from **Work in the live model** and a new request ID. Supply just the changes in `patch`; omitted fields stay as they are. Use `null` to clear an optional override only where the schema allows it. Do not replace a whole model or write a live model file directly.
3. Read back the changed fields. If you need another edit, get a fresh stamp. Do not infer persistence from an accepted update.

| Object                               | Tool                                 | Target ID            |
| ------------------------------------ | ------------------------------------ | -------------------- |
| Model-wide properties                | `archie_set_model_properties`        | Active model stamp   |
| Active drawing's properties          | `archie_set_diagram_properties`      | Active drawing stamp |
| Structural element and its depiction | `archie_set_element_properties`      | `elementId`          |
| Relationship and its depiction       | `archie_set_relationship_properties` | `arrowId`            |
| Dynamic step                         | `archie_set_step_properties`         | `stepId`             |
| Deployment instance                  | `archie_set_instance_properties`     | `instanceId`         |
| Diagram note                         | `archie_set_note_properties`         | `noteId`             |
| Visual group                         | `archie_set_group_properties`        | `groupId`            |

To rename the active drawing and add its description, call `archie_set_diagram_properties` with the fresh stamp and a new request ID, plus `patch: { "title": "Reservations", "scopeText": "Applications and data stores that handle holds" }`. Use `patch.titleBlockPosition` or `patch.keyPosition` to position a canvas annotation; `null` resets its position. Use `patch.titleBlockVisible` or `patch.keyVisible` to add or remove it without losing its content. To change just a model-wide appearance setting, inspect the existing settings, send that single field to the model setter, then confirm neighbouring settings stayed unchanged. If a tool or field is absent, identify the unsupported change rather than putting it in a different field. If the client may have cached an older tool list, reconnect or reload it first.

For a walkthrough from C1 through C3 and into code, see the [library reservation example](references/library-reservation-example.md).

## Limits that affect the model

| Need                               | Supported approach                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cross-boundary relationship        | Use `archie_add_relationship` with the actual element IDs. Follow the [zoom-out check](#when-to-link-a-child-arrow-to-a-parent-summary) before adding a parent link.                                                                                                                                                                                                                       |
| Interface, function, type or table | With C4 in scope, use `archie_add_code_construct` and its live schema. If a code construct or relationship is unsupported in that session, use the editor or report the gap.                                                                                                                                                                                                               |
| Landscape                          | Use `archie_create_landscape` while following. Place existing elements as references with `archie_place_element`, without changing their home.                                                                                                                                                                                                                                             |
| Dynamic diagram                    | Use `archie_create_numbered`, place both participants, and call `archie_add_interaction`. For lifelines, typed messages and UML frames, use [sequence authoring](references/sequence-authoring.md). Verify step order.                                                                                                                                                                     |
| Deployment                         | Use `archie_create_deployment` for the environment and `archie_add_deployment_node` for nodes with a child drawing, or `archie_add_infrastructure_node` for infrastructure without one. Inspect the automatically created host drawings; activate the host's drawing before `archie_place_deployment_instance` with `hostElementId`, the application container's `elementId`, and `count`. |
| Visual group                       | Use `archie_add_visual_group` with the IDs of ungrouped local cards.                                                                                                                                                                                                                                                                                                                       |
| Connector geometry                 | `archie_set_arrow_layout` changes the route and label centre, not what the relationship means. The live MCP schema accepts explicit straight, angled, or curved routes. Use canvas coordinates, not screen pixels.                                                                                                                                                                         |
| Model-wide deletion                | Preview the impact with `archie_preview_model_deletion`; do not use deletion just to declutter a view. Confirm only the intended reviewed change with its token in the same active scope. Open the parent if the deletion would remove the currently active drawing.                                                                                                                       |

## Review each drawing visually

After each authoring batch and before handoff, activate the drawing and call `archie_screenshot` with `modelId` and `diagramId` once the committed drawing has settled. The MCP result is a PNG of the whole drawing, not the viewport; it excludes pan, zoom and editor controls. The tool does not take a path or write a file.

1. Open the image. Look for crowded or overlapping shapes, clipped or obscured text, and lines crossing cards, labels or one another. Verify arrowheads and reading order.
2. Correct the drawing in a fresh batch. Move cards with `archie_move_element` or the element setter's `patch.position`. Use the relationship setter's `patch.source` or `patch.target` to change the connected element when needed. For routing without changing the connected elements, use `patch.route`, `patch.labelPosition`, `patch.bends`, `patch.curve`, or `patch.anchors`. For example, `patch: { "anchors": { "start": { "side": "right", "offset": 0.5 }, "end": null } }` attaches the start to the right-edge midpoint and restores automatic attachment at the end. Use canvas coordinates, not screenshot pixels.
3. Take a new screenshot after corrections and verify the affected areas. Do not claim a visual pass without seeing the new image.

If the client cannot display MCP images, say so. Use the supported editor view for visual review if available; otherwise use `archie_inspect_geometry` and `archie_inspect_lint` and state that the visual review was not done.

## Verify and hand over

- Use `archie_inspect_diagram` to verify ownership, placements, endpoints and labels. On the settled active view, call `archie_inspect_geometry` and `archie_inspect_lint` with `modelId` and `diagramId`. Compare their revision and navigation generation with the active drawing; wait and retry if the frame is not ready. Geometry and lint supplement the screenshot; they do not replace visual review. An accepted edit does not prove that it rendered or was saved.
- Verify context → container → component → code when those views are in scope. For every intended child drawing, confirm the expected elements and separately authored arrows (or give an evidence-based reason there are none) before describing it as complete.
- Treat `presented: true` as confirmation that the edit rendered, not that it reached the file. If the edit receipt says `saved: false` and the model has a file, recheck persistence with a fresh `archie_inspect` after autosave. Confirm that the saved revision covers the edit before saying it is saved. For an untitled model or a save conflict, use the editor's **File → Save** or **Save As…** if authorised, otherwise ask the user to save or resolve the conflict. Do not write the live session’s file directly; use the offline-copy workflow if authorised.
- Use **File → Export → Model PDF…** for a whole-model PDF. Confirm the pages and bookmarks match the populated views. Report edits, saves, and exports separately.
- Report only what you verified: drawings completed, gaps and their reason, persistence, and any export. Keep the handoff concrete.

Adapted from Gino Coates's C4 modelling skill and Simon Brown's [C4 model](https://c4model.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). This adaptation adds Archie-specific authoring, validation, and handoff.
