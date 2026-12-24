# Connect a local agent to Archie

Open Archie desktop and select the model. Add an MCP stdio server to the agent's settings using the installed Archie executable with the argument `--archie-mcp`. On macOS a typical configuration is:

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

Use the executable's installed path. If the desktop app uses a custom Electron profile, pass the same `--user-data-dir=/absolute/path` when launching the adapter. The adapter connects to the running editor; it does not open an editor on its own.

Archie prompts before granting access. The client name is reported by the client, not verified. Connect grants access to the named open model on that connection. If there is no open model, approval permits creating one model; access then stays with that model. The architect still chooses the file location with File → Save.

After approval, Archie follows the first connected agent by default. Additional connections do not change who controls navigation. Use **Follow** in the status bar to hand navigation back after taking over. **Take over** or selecting a drawing yourself pauses the agent's work on its prior drawing. Return to that drawing yourself, or use **Resume** to let it return once. Either way it needs a fresh inspection before editing; rejected edits never run later.

Use **Disconnect** to end the connection without losing accepted edits. Switching models, quitting or closing the client also disconnects it. To work in another model, select it in Archie and reconnect with a fresh approval.

## Tools

| Tool | Effect |
| --- | --- |
| `archie_inspect` | Returns the active drawing and a connection-bound inspection ID, plus revision and navigation generation. |
| `archie_inspect_diagram` | Reads a drawing of the approved model without navigating there. |
| `archie_create_model` | Creates the one initial model permitted by a no-model approval. |
| `archie_add_system` / `archie_add_person` | Place a card in the active context. For the primary system use `focal: true` when no focal system exists. |
| `archie_add_container` | Place a container in the active system view. Give both `width` (64–2048) and `height` (48–2048) in canvas units, or omit both. A sized placement is one Undo step. Optional `technology` and `shape` describe the container. |
| `archie_add_component` | Place a component in the active container’s component drawing, optionally with `technology`. |
| `archie_add_class` | Place a class in the active code drawing. No repository or source files are needed. |
| `archie_rename_element` | Rename an active placement without changing its identifier or layout. |
| `archie_add_arrow` | Connect two cards on the current context, container, landscape or deployment drawing, or two components on the current component drawing. On a code drawing, use a class as the source, an interface as the target and `Implements` as the label. Optional `protocol` records the wire protocol. |
| `archie_move_element` | Move a placement in the active drawing. |
| `archie_activate_diagram` | Open an existing drawing while following, or spend the one-shot Resume permission. |
| `archie_create_sequence` / `archie_create_landscape` / `archie_create_deployment` | Create and open a separate drawing while the architect is following. |
| `archie_place_sequence_participant` | Place an existing person, system, container or component as a lifeline on the active sequence. |
| `archie_add_deployment_node` | Place a node on the active deployment drawing. Its nested deployment view is created with it. |
| `archie_place_landscape_system` | Place an existing system by ID on the active landscape. |
| `archie_add_sequence_message` | Append a message on the active sequence. Supply `messageKind` (`sync`, `async`, `reply`, `self`, `create`, `destroy`, `found`, `lost`), and optionally `guard`. Omitted kind keeps the classic message. Self, found and lost use the known lifeline for both `source` and `target`; found/lost can attach to a frame gate by `gateId`. |
| `archie_add_sequence_item` / `archie_edit_sequence_item` / `archie_remove_sequence_item` | Place, update or remove a local sequence annotation: `activation`, `termination`, `gate`, `fragment`, `reference`, `duration`, `time` or `note`. Use `participant`, `startStep` and `endStep` to anchor, `operator` and `guards` for combined fragments, and `reference` for another sequence drawing. Edits take an `itemId` and a nonempty `patch`. |
| `archie_set_sequence_frame` | Set `visible` to show or hide the outer `sd` frame. |
| `archie_place_deployment_instance` | On a host's active deployment drawing, place an application container by ID with a count of 1–1000. Supply the host element ID and canvas coordinates. |
| `archie_preview_model_deletion` | Review the model-wide impact of deleting an element placed on the active drawing. Returns a token without editing. |
| `archie_confirm_model_deletion` | Commit the exact reviewed deletion as one Undo step. |
| `archie_set_arrow_layout` | Set a visible arrow’s route and label centre without changing its endpoints. |
| `archie_add_note` | Place a note at a canvas point on the active drawing. |
| `archie_move_visual_group` | Move one group and its members by a canvas-space delta. |
| `archie_align_top` | Align the top edges of 2–64 placed containers as one Undo step. |
| `archie_inspect_geometry` | Read the active resting drawing’s geometry, including SVG text bounds and card overlaps. |
| `archie_inspect_lint` | Read the active drawing’s lint findings as shown in the editor. |

### Property edits, batch authoring and screenshots

- Use `archie_set_model_properties`, `archie_set_diagram_properties`, `archie_set_element_properties`, `archie_set_relationship_properties`, `archie_set_step_properties`, `archie_set_instance_properties`, `archie_set_note_properties` or `archie_set_group_properties` with a nonempty `patch`. Omitted fields stay unchanged. The live schema identifies nullable overrides. Scope, IDs and depictive references cannot be rewritten as generic properties.
- Use `archie_apply_batch` with one fresh inspection and 1–32 ordered operations on the active drawing. Each operation contains a tool and its task-specific `arguments`, without the inspection stamp. An add operation can return a named `as` alias; use `"$alias"` in a later ID field. The batch either commits all edits as one Undo entry or commits none. Navigation and reviewed deletion are separate operations.
- Use `archie_add_code_construct`, `archie_add_infrastructure_node`, `archie_add_interaction`, `archie_place_element`, `archie_add_relationship`, `archie_add_visual_group` and `archie_create_numbered` for the additional authoring paths. Use `archie_add_relationship` for a child relationship to an available immediate-parent reference. Set its optional `parentArrowId` to link it to a matching summary on the immediate parent drawing. On an existing child, use `archie_set_relationship_properties` with `patch.parentArrowId`; `null` unlinks it without deleting either arrow.
- Use `archie_screenshot` with the approved model ID and the active diagram ID. It returns the complete committed drawing as fitted PNG image content, without panels or unrelated desktop content. Check readability visually, adjust shapes with `archie_move_element` and arrow endpoints or border attachments with `archie_set_relationship_properties`, then take another screenshot.
- Use `archie_inspect` to see Follow or parked mode and current save status. An existing file may autosave after the edit receipt. A new file, save conflict or explicit export still needs the desktop workflow.

Use the inspection ID from the current connection for every mutation, including initial model creation. If the architect changes drawings or an edit advances the revision, inspect again before issuing a new mutation. A successful edit returns its accepted revision. If navigation overtakes the first response, it can acknowledge the edit as historical without claiming its frame is visible. The separate `presented` and `saved` flags report whether that exact edit was painted and whether verified local file publication had already completed.

Review the deletion impact before confirming. If deleting an element would also delete the active drawing, open the element's parent drawing before requesting the preview. The preview lists affected deployment instances with their environment and host path when Archie can resolve it. Preview with the current inspection and use the returned token for confirmation on the same connection, revision and active drawing. After an edit, a navigation change, opening another model, or a newer preview, request a new review.

Geometry and lint report the exact committed revision and navigation generation they inspected. Geometry uses canvas units, not screen coordinates. During a drag or navigation, read again after the drawing settles. A rectangle overlap is not necessarily concealment: full concealment is reported only when a later opaque box covers the earlier card silhouette, including a person’s head. Overlap endpoints use depiction keys so a local copy and its ghost are distinct.

Give each mutation a separate application request ID and reuse it unchanged when retrying that mutation. Identical retries return the original receipt while its grant and drawing scope are still valid; they do not write or add an undo step again. Different arguments under the same request ID are rejected. If the application ID is omitted, the JSON-RPC request ID is used, but the current inspection ID is still required. After a refusal, inspect again and use a new request ID for a genuinely new action. The adapter cannot access unopened library models or save files. The browser edition does not expose an MCP service.

Archie negotiates [MCP stdio 2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports). It uses the [initialization lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle) and [tool discovery/calling methods](https://modelcontextprotocol.io/specification/2025-06-18/server/tools).

### Sequence authoring batch

Place the participants first. Add ordinary messages with their two placed IDs; add a
self call by using the same ID for both. To route an external message via the frame,
add a gate (`kind: "gate"`, with a point on the edge), alias it in the batch, then
pass its alias as `gateId` on a found or lost message. To add an execution occurrence,
alias the messages that bracket the execution and use their aliases as `startStep`
and `endStep` on an activation with the lifeline's `participant` ID. Use
`archie_set_step_properties` to edit message kind, guard, gate, and order; setting
guard or gate to null clears it. Inspect the drawing to read the authored
`steps`, `sequenceItems` and `sequenceFrame`, then capture a screenshot to review the result.
