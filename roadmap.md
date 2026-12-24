# Archie v1 delivery roadmap

Archie v1 delivers an offline desktop editor for Windows, macOS and Linux and a private hosted editor. Either can author all seven C4 diagram types and transfer an independent editable model. The desktop app also lets the author connect and steer a local agent. Gino selected Chromium A2.7 on 8 December 2026. Electron hosts desktop, Next.js serves web, and both share the React/SVG editor and TypeScript model library. [Product specification](docs/specs/archie-v1.md) · [Approved architecture](docs/architecture.md) · [Decision record](docs/adr/0012-use-chromium-and-nextjs.md)

This plan covers 13 product stories, all 20 feature files, 237 named scenarios and 249 acceptance cases after expanding scenario outlines. The six release exercises combine those behaviours on the same authored model. [Scenario index](features/README.md) · [Scenario tree](features/scenario-tree.md)

## Delivery milestones

### 1. Establish the offline desktop editing loop

Open the installed app without an account or network. Draw a context, save to a chosen YAML path, close and reopen through the app or OS file association. Subsequent edits autosave. Save As creates an independent copy, removing a library entry preserves its file, and one completed gesture is one undoable action.

Stories 1, 4, 10, 11, 13.

### 2. Develop and maintain all seven C4 diagram types

Drill into either system, develop containers, components and code in place, trace grouped arrows and navigate to authored drawings. Show multiple landscapes, both dynamic styles and separate deployments with nested nodes, infrastructure and replica counts. Reuse shared identities, relocate a component, remove one depiction and preview and undo model-wide deletion.

Stories 1–3, 7, 10.

### 3. Make drawings readable, reviewable and publishable

Position and resize depictions, pan and zoom, route arrows and move labels. Arrange a selection, groups and notes. Apply themes and local overrides, edit diagram keys and lint the active drawing. Export SVG, PNG and printable PDF of the visible drawing, including unfinished content.

Stories 4–6.

### 4. Keep desktop files safe and add live local agent authoring

Preserve both versions after an external file change, recover a failed save and verify interruption during file transitions. Watch and steer a local Model Context Protocol (MCP) agent, pause and resume, undo individual calls and disconnect. Exercise all seven diagram types and have the agent inspect and correct visual overlap.

Stories 7–11.

### 5. Build the private web library and survive disconnection

Register, sign in and recover a private account. Create, reopen, edit and explicitly delete owned models. Verify account isolation and competing saves. Recover pending work after reopening the same browser offline. On reconnect, commit once against an unchanged base or save an independent copy while preserving the hosted model.

Stories 10, 12.

### 6. Transfer the complete editable model between editions

Open supported older files and reject invalid content before changing working data. A desktop-to-web-to-offline-desktop round trip preserves all seven drawings, references, ordered interactions, placements, counts, geometry and appearance. The recipient can edit independently.

Stories 6, 10–13.

### 7. Qualify production builds for release

Agree supported environments and evidence thresholds, measure larger-model work, rehearse backup restoration and compatible rollback, and verify signed desktop packages and supported browsers. Run all six release exercises on the same authored model and review evidence for the exact candidate.

Stories 1–13.

## Dependency order and decisions

- Start with the offline create, edit, save and reopen path. Extend the same model through the structural levels before adding the cross-boundary detail and reparenting checks. The supporting diagram types can progress in parallel when their shared prerequisites are available.
- Start account and private library work after the first editing loop. Desktop file recovery can proceed alongside supporting diagrams. Desktop agent scope and live editing build on the file and session boundaries. Full agent authoring and inspection depend on the corresponding visual commands.
- Qualify YAML imports against a versioned file contract before the complete cross-edition journey. Publishing a diagram checks what is visible on that drawing. Editable transfer checks the whole model, including inactive drawings and their references.
- After backlog review, start the supported environment decision alongside delivery. Resolve the browser, OS and filesystem matrix, representative workloads, backup retention, acceptable data loss and recovery time before production qualification. Engineering and QA measure the exact candidate against those decisions. The 20- and 120-diagram examples are workload fixtures.
- Dates and priorities are open. After maintainer review, obtain the Design Lead’s requirements for material UI changes. Each engineering plan needs independent QA review at 99/100 or higher and Gino’s approval of the exact revision before coding.

## Release decision

| Release exercise | What QA must observe on the release candidate |
| --- | --- |
| Design from a blank canvas | A person and a local agent each develop the four structural levels from a brief. Observe the agent’s first edit live and its independent correction of a fully obscured element. |
| Tell several stories about one design | Keep two landscapes, both dynamic styles and two deployment environments. Rename a shared container once and verify each drawing keeps its own colour, order, labels or placements. |
| Retain human control | Observe an inactive-diagram edit, a stale revision, explicit resume and disconnect. Reversing one accepted agent call leaves preceding edits intact. |
| Rearrange and retire part of the model | Check grouped layout, expansion displacement, relocation, deleting a parent arrow, and previewing and undoing an architectural element’s deletion across the model with original identities and geometry. |
| Hand work to another author | Transfer the editable model both ways and export a selected drawing in all three formats. Save and export with outstanding lint. Verify the original and imported copies can diverge. |
| Recover interrupted work | Preserve both versions after external desktop replacement or failed save. Recover a closed offline browser session, then test unchanged and changed hosted revisions. |

Record the exact build, supported environment and evidence per exercise. Use packaged production builds for file dialogs, offline launch, input and print checks. Rehearse hosted restore and rollback in an authorised test environment. QA independently verifies the candidate, with independent visual verification where applicable. The Product Owner coordinates acceptance. [Release acceptance](docs/specs/archie-v1.md#end-to-end-release-acceptance) · [Architecture recovery contracts](docs/architecture.md#security-observability-and-recovery)

### Engineering evidence for release

| Question for the release review | Evidence from the candidate |
| --- | --- |
| Which drawing survives an interrupted save? | Compare the bytes at the original and alternate desktop paths and the edits still visible in the app. On web, lose a reply after the service commits, reopen in another tab and verify exactly one saved result while later edits remain pending. |
| Can a reader trust the exported drawing? | Compare the last accepted canvas with an offline SVG, a PNG across tile boundaries and a paginated PDF at the requested scale. Check text and arrowheads at the edges and preserve an earlier export on failure. |
| Can the service recover and support the agreed workload? | Restore an isolated backup and reconcile a browser request from before the restore. Measure rendering as the visible drawing grows and write volume as inactive diagrams accumulate. Use those measurements for the operating cost estimate. |

## Scenario coverage

The feature files below contain the acceptance scenarios. The case column counts ordinary scenarios once and each Scenario Outline example separately.

| Feature | Named scenarios | Cases |
| --- | ---: | ---: |
| [agent drawing](features/agent-drawing.feature) | 15 | 15 |
| [agent session](features/agent-session.feature) | 19 | 19 |
| [app launch](features/app-launch.feature) | 4 | 6 |
| [architect journey](features/architect-journey.feature) | 2 | 2 |
| [c4 hierarchy](features/c4-hierarchy.feature) | 36 | 36 |
| [canvas layout](features/canvas-layout.feature) | 15 | 17 |
| [deployment diagrams](features/deployment-diagrams.feature) | 15 | 15 |
| [desktop files](features/desktop-files.feature) | 16 | 18 |
| [dynamic diagrams](features/dynamic-diagrams.feature) | 15 | 15 |
| [history and conflicts](features/history-and-conflicts.feature) | 13 | 13 |
| [hosted accounts](features/hosted-accounts.feature) | 13 | 13 |
| [landscapes](features/landscapes.feature) | 7 | 7 |
| [lint and export](features/lint-and-export.feature) | 10 | 15 |
| [model identity](features/model-identity.feature) | 10 | 10 |
| [notation and keys](features/notation-and-keys.feature) | 11 | 11 |
| [portable models](features/portable-models.feature) | 13 | 13 |
| [removal and deletion](features/removal-and-deletion.feature) | 8 | 8 |
| [structural relationships](features/structural-relationships.feature) | 7 | 7 |
| [web recovery](features/web-recovery.feature) | 5 | 5 |
| [working models](features/working-models.feature) | 3 | 4 |
| **Total** | **237** | **249** |
