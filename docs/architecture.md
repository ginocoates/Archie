# Archie v1 production architecture — Chromium desktop and Next.js web

**Approved for Archie v1 on 8 December 2026.**

## Overview

Archie lets architects and software engineers draw a system, move between its C4 views and share the model with its layout intact. An author can work offline on Windows, macOS or Linux, or keep a private model in Archie’s hosted web edition.

In the Chromium design, both editions use a React and SVG editor and a shared TypeScript model library. Electron connects the desktop editor to the author’s files and, with permission, a local agent. Next.js serves the web editor and stores account models in PostgreSQL. Authors move a model between editions by exporting and importing an editable copy.

[System context](#level-1--system-context) · [Archie v1 specification](specs/archie-v1.md) · [Glossary](../GLOSSARY.md) · [Accepted architecture decisions](adr/)

## Scope

The model kernel and navigator support system context, container, component and code diagrams, plus named landscapes, dynamic diagrams and deployment diagrams. The navigator follows stable element identities across drawings. Layout, notes, overrides and keys belong to each drawing. An author can save a model at any point and return to it with its relationships and layout intact. [Model, file and editing contracts](#model-file-and-editing-contracts)

Both editions expose the full visual editor. Authors can exchange the editable model as YAML, export a populated drawing as SVG, PNG or printable PDF, or export all populated model drawings to one PDF in drawing order. Empty child views stay in the editable model but are never published as diagrams. Model PDFs default to centered, light-print A4 pages with per-drawing orientation and PDF bookmarks; the export options can keep the model theme or use a fixed orientation. Desktop also exposes all seven diagram types through the Model Context Protocol (MCP) while the author has granted a local agent access. The host checks each edit against the active drawing and reports when the accepted change is visible. Hosted models belong to the signed-in author. Explicit YAML transfer creates an independent copy. The desktop file and hosted copy evolve independently. Hosted MCP and simultaneous multi-person editing remain outside the v1 boundary. [Desktop command flow](#desktop-command-and-persistence-flow) · [Hosted accounts and recovery](#hosted-accounts-and-interrupted-work)

## Constraints

| Source | Architectural constraint |
| --- | --- |
| Stories 1–7 and 13. ADRs 0001, 0003–0004, 0006, 0008–0010 | The portable model preserves shared identities and diagram-local geometry across editions. The canvas and exporters consume the same scene. |
| Stories 8–11. ADRs 0002, 0005, 0007 | The desktop host serialises edits to the active model. Local agents and human gestures use the same revision checks and inverse operations. |
| Story 12. ADR 0011 | The server owns the account copy. The browser retains the owner’s interrupted session independently of connectivity. |

## Assumptions

| Assumption | Impact if false | How to validate | Owner |
| --- | --- | --- | --- |
| Supported browsers preserve SVG geometry, text input and print layout with the bundled fonts. | Labels or print layout could differ between editors. | Compare input, text metrics and printable exports on the supported platforms. | Engineering and QA with Design Lead |
| Local volumes support identifiable, backup-preserving file replacement. | An ambiguous write leaves the drawing unsaved. | Check installed and displaced bytes across interruption and two writers on each supported volume. | Engineering and QA |
| The browser profile retains the compatible shell, fonts and owner-bound journal. | A closed tab may lose work after the last hosted save. | Check offline reopen, quota failure and eviction for the supported browser policy. | Product Owner and QA |
| The illustrative workload fits one region and database primary. | Concurrency or recovery targets may change capacity and cost. | Compare measured workload and recovery times with service targets. | Product Owner and Engineering |

## C4 Diagrams

Rectangles label actors, applications or components. Cylinders are stores. Arrows name the operation or dependency. Named boundaries identify ownership or execution location. The model and session kernel is a linked library inside each editing authority.

### Level 1 — system context

```mermaid
flowchart LR
  U["Architect<br/>Person"] -->|Draws, reviews and transfers models| A["Archie<br/>Software system"]
  G["External local agent<br/>Software system"] -->|Draws in the chosen desktop model| A
  A -->|Requests account registration and recovery| I["Identity provider<br/>External software system"]
```

The same person can author either locally or in a private hosted account. The identity provider handles authentication and recovery mail. Its availability affects web sign-in. A desktop session has no dependency on that service.

### Level 2 — containers

```mermaid
flowchart TB
  U["Architect · person"]
  G["External local agent · system"]
  I["Identity provider · system"]
  subgraph Archie["Archie"]
    D["Desktop editor · Chromium and React<br/>Presents drawings"]
    C["Local MCP bridge · executable<br/>Adapts the agent transport"]
    B["Desktop host · Electron and Node.js<br/>Owns session and local files"]
    F[("Project file · YAML<br/>Authored model")]
    W["Web editor · browser and React<br/>Edits and recovers drawings"]
    J[("Browser work store · IndexedDB<br/>Account-bound pending work")]
    N["Hosted application · Next.js on Node.js<br/>Authorises account and model operations"]
    P[("Private model store · PostgreSQL<br/>Models and write receipts")]
  end
  U -->|Edits offline| D
  G -->|Sends MCP requests over stdio| C
  C -->|Calls approved session over local IPC| B
  D -->|Sends typed editing intents over IPC| B
  B -->|Publishes committed changes over IPC| D
  B -->|Opens and replaces selected file| F
  U -->|Edits in browser| W
  W -->|Records recoverable edits transactionally| J
  W -->|Loads and saves via HTTPS| N
  N -->|Checks identity via OIDC| I
  N -->|Commits owner-scoped snapshots via SQL| P
```

The desktop host also owns a local library index and short-lived session capabilities. The installed MCP bridge is an executable adapter between the external client's standard input/output and a per-user local socket or named pipe. Closing the host invalidates every bridge. The web editor downloads from Next.js. Its cached editor shell has a fixed build identifier. Next.js server handlers own identity and database access. The packaged desktop editor opens bundled assets directly and does not start a Next.js server. [Next.js client and server boundaries](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [MCP transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)

### Level 3 — components inside the desktop host

```mermaid
flowchart TB
  D["Desktop editor · neighbouring container"]
  G["Local MCP bridge · process adapter"]
  subgraph B["Desktop host · Electron main process"]
    Gate["Session gate · TypeScript<br/>Checks agent scope and navigation"]
    Queue["Command coordinator · TypeScript<br/>Orders commands and session transitions"]
    Kernel["Model kernel · TypeScript<br/>Validates and applies reversible changes"]
    Save["File repository · Node plus native adapter<br/>Owns path, fingerprint and replacement"]
    Events["View publisher · TypeScript<br/>Signals revision and awaits drawn frame"]
  end
  D -->|Sends local gesture or navigation intent| Queue
  G -->|Submits a session-bound call| Gate
  Gate -->|Enqueues authorised intent| Queue
  Queue -->|Rechecks grant and target before commit| Gate
  Queue -->|Evaluates domain change at expected revision| Kernel
  Queue -->|Persists resulting revision| Save
  Queue -->|Publishes accepted or unsaved state| Events
  Events -->|Delivers change via IPC| D
```

The coordinator owns the edit queue, session gate and view acknowledgements. The file repository owns local writes. [Agent edit and delivery checks](#how-the-desktop-host-admits-an-agent-edit)

The web editor uses the same kernel inside a browser worker. Its recovery coordinator owns IndexedDB transactions, active branch and pending requests. The web client sends a proposed change set to Next.js, which uses the kernel again to validate the change independently. Both desktop and web use a scene builder and an SVG presenter in the renderer. The scene builder owns text geometry, hit regions, z-order, expansion offsets and export inputs. The canvas and exporters share its arrow paths, label positions and font metrics.

### Level 4 — proposed code view of the model kernel

```mermaid
classDiagram
  class ModelRevision {
    modelId
    revision
    graph
    diagrams
  }
  class EditIntent {
    baseRevision
    targetDiagram
    operation
    arguments
  }
  class ModelKernel {
    validateIntent()
    applyIntent()
    previewImpact()
  }
  class ChangeSet {
    beforeAndAfter
    changedIds
    inverse
    label
  }
  ModelKernel ..> EditIntent : checks target and revision
  ModelKernel ..> ModelRevision : reads shared facts and depictions
  ModelKernel ..> ChangeSet : produces one atomic edit
```

The kernel operates on model values. The coordinator handles external effects. A change set may contain edits across many diagrams, for example on a shared rename. It identifies precisely what to redraw, persist and restore. The coordinator owns pending or saved status, authority and history.

## Physical Architecture Diagrams

```mermaid
flowchart TB
  subgraph Device["Author device · local user boundary"]
    E["Desktop editor and host<br/>Signed Electron package"]
    C["Local MCP bridge<br/>Agent-launched executable"]
    Y[("User-selected project path<br/>YAML and staged file")]
    W["Web editor<br/>Browser process and worker"]
    J[("Origin storage<br/>IndexedDB and shell cache")]
    C -->|OS-protected local IPC| E
    E -->|Replace and verify| Y
    W -->|Save pending work locally| J
  end
  subgraph Cloud["Archie-operated hosted production · one region"]
    L["TLS ingress<br/>Routes requests"]
    A["Hosted application<br/>Replaceable Next.js instances"]
    P[("Private model store<br/>Managed PostgreSQL primary")]
    BK[("Backup storage<br/>Encrypted recovery copies")]
    L -->|Forwards HTTPS| A
    A -->|Pooled TLS SQL| P
    P -->|Snapshots and recovery log| BK
  end
  I["External identity provider"]
  W -->|Same-origin HTTPS| L
  A -->|OIDC exchange| I
```

The hosted deployment has one application instance and a managed PostgreSQL primary. Stateless application instances can share the primary behind the same ingress. Authentication and model responses bypass caches. Only hashed public application assets are cacheable. Each signed desktop package includes the renderer, fonts, icons and OS file associations. Local agent editing, rendering and export work offline.

Hosted saves depend on the application and PostgreSQL primary in this region. The browser retains pending work locally. [Browser recovery](#hosted-accounts-and-interrupted-work)

## Detailed Design

### Sequences

#### From mouse to screen

Application B starts at (20, 40). While the author drags it through (50, 60), its box and attached arrows follow the mouse. On a valid release at (100, 80), Archie changes B’s position in this drawing. Undo once returns it to (20, 40). These are positions of the box in diagram units. Grabbing a corner keeps that corner under the pointer. [One completed drag](../features/history-and-conflicts.feature) · [Diagram-local layout](../features/canvas-layout.feature)

```mermaid
sequenceDiagram
    actor A as Author
    participant I as React input
    participant V as SVG presenter
    participant K as Edit authority
    Note over I,K: Desktop example · browser history timing below
    A->>I: Press Application B
    I->>V: Resolve the hit in the displayed scene
    V-->>I: Depiction B in the active diagram
    I->>I: Capture pointer, start position and base revision
    loop While dragging
        A->>I: Move the mouse
        I->>V: Preview B at its start plus the pointer delta
        V-->>A: Paint B and its attached arrows
    end
    A->>I: Release at the final position
    I->>K: Move B in this diagram at the captured revision
    alt Target and revision still current
        K->>K: Accept one desktop move and retain its inverse
        K-->>V: Publish accepted layout and revision
        V-->>A: Paint the accepted drawing
    else Another edit or navigation won
        K-->>I: Reject the move
        I->>V: Drop preview and draw the current diagram
        V-->>A: Show the current drawing and explain the conflict
    end
```

##### Which shape is under the mouse?

```mermaid
flowchart TD
    Press["React receives pointerdown on the SVG surface"] --> Map["Apply the inverse SVG screen transform to clientX and clientY"]
    Map --> Hits["Resolve eligible SVG hit regions in reverse paint order"]
    Hits --> Next{"Another candidate?"}
    Next -->|No| Empty["Background hit · no shape drag"]
    Next -->|Yes| Test{"Inside its active shape or handle?"}
    Test -->|No| Next
    Test -->|Yes| Which{"What was hit first?"}
    Which -->|Other tool or handle| Other["Route to its own interaction"]
    Which -->|Movable box| Grab["Keep the depiction ID, pointer, grab point,<br/>box origin, diagram and base revision"]
```

The browser dispatches the press to the frontmost eligible SVG hit region. React resolves that region to the depiction or handle in the active drawing. Capturing the initiating pointer on the SVG surface keeps motion and release coming to Archie when the mouse leaves the box. [Pointer capture](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) · [SVG screen transform](https://developer.mozilla.org/en-US/docs/Web/API/SVGGraphicsElement/getScreenCTM)

For example, press B at diagram point (25, 43) when B is at (20, 40). The grab offset is (5, 3). At a zoom of two screen units per diagram unit, moving the pointer 40 screen units right shifts B 20 diagram units. When the pointer reaches (105, 83), B is at (100, 80).

##### When does the drag change the drawing?

```mermaid
flowchart TD
    Grab["Active drag on B"] --> Event{"Next event from this gesture?"}
    Event -->|Move| Preview["Preview B at its start plus pointer travel<br/>Redraw B and attached arrows"]
    Preview --> Event
    Event -->|Escape or lost input| Cancel["Discard preview and ignore late release"]
    Event -->|Release| Target{"Current model, diagram, target<br/>and starting revision?"}
    Target -->|No| Stale["Show the winning drawing<br/>Explain the stale gesture"]
    Target -->|Yes| Change{"Final position differs from its start?"}
    Change -->|No| EndDrag["Clear preview · history unchanged"]
    Change -->|Yes| Intent["Send one move to the Electron host or browser worker"]
    Intent --> Check{"Still valid at the serial commit point?"}
    Check -->|No| Stale
    Check -->|Yes| Accept["Use B’s final diagram coordinates<br/>Publish the resulting scene"]
```

Electron sends the move to the desktop host over local IPC. On web, the browser worker accepts it against the local working branch. The saved indicator changes only when a matching file publication or hosted receipt confirms it. Undo restores B and its attached arrows to their previous positions. Other drawings of B retain their own layouts. [Revision rules](adr/0005-reject-stale-agent-edits.md) · [Undo rules](adr/0007-undo-each-mcp-edit-separately.md)

##### How the box and arrow reach the display

```mermaid
flowchart TD
    M["Working model and active diagram"] --> S["Scene builder resolves visible boxes and styles"]
    G["Optional drag offset for B"] --> S
    S --> R["Fit the arrow to both box borders<br/>Place its arrowhead and label"]
    R --> V["React updates SVG shapes, paths and text by depiction ID"]
    V --> Fresh{"Still the current scene and preview generation?"}
    Fresh -->|Superseded| Drop["Discard the queued update"]
    Fresh -->|Current| B["Browser paints the changed graphics<br/>and composites the frame"]
    B --> D["Author sees the box and arrow together"]
```

The scene is a drawing recipe in diagram units. Moving B changes its bounds and the geometry of every visible arrow attached to it. The relationship keeps its source and target IDs, and each label keeps its authored anchor. The SVG presenter updates the affected graphics in drawing order. The browser converts them to pixels for the current zoom and display density. A preview pairs the latest pointer offset with the working drawing. It expires when the gesture ends. The frame key includes model, diagram, revision, viewport and preview generation. Export reads the accepted scene without the pointer, handles or selection. [Browser painting and compositing](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work)

A frame and a save have different completion signals. The desktop host tracks the presented diagram and revision separately from file publication. On web, the editor can draw before a server reply, marks work locally recoverable only after its IndexedDB transaction, and marks it saved to the account only on the matching hosted receipt. If storage fails, the visible work is labelled unsaved. [Desktop file and frame outcomes](#desktop-command-and-persistence-flow) · [Hosted recovery](#hosted-accounts-and-interrupted-work)

##### Why the arrow stays attached

```mermaid
flowchart TD
    Move["Application B moves in the active diagram"] --> Find["Find visible arrows that refer to B by ID"]
    Find --> Route["For the straight arrow from C to B,<br/>take the line between the two box centres"]
    Route --> Clip["Start where it leaves C’s border<br/>Finish where it meets B’s border"]
    Clip --> Tip["Orient the arrowhead along the final segment<br/>Place the label at its authored anchor"]
    Tip --> Ink["Include old and new box, stroke, tip and label bounds in the redraw"]
```

A drawing's optional `arrowLayouts` list stores one entry per depicted relationship, with a route style, a label centre in diagram units, or both. These settings belong to that drawing, even when several drawings depict the relationship. Auto keeps the existing route and label placement. Removing a relationship depiction removes its local layout. Files with authored layout require a reader that supports the field.

In the canvas example, “Sends a request” still belongs to the arrow from Application C to Application B. Only its drawn geometry changes. Angled and curved paths use the authored route and its endpoint directions. [Arrow routes and labels](../features/canvas-layout.feature)

##### Drawing a new relationship

```mermaid
flowchart TD
    Tool["Choose Connect"] --> First["Pick the source box"]
    First --> Tip["Preview the arrow to the pointer"]
    Tip --> How{"Finish or cancel?"}
    How -->|Cancel| Clear["Remove the preview"]
    How -->|Choose a target| Check{"Valid endpoints, diagram<br/>and revision?"}
    Check -->|No| Reject["Explain the failure<br/>Keep drawing and history"]
    Check -->|Yes| Add["Create relationship and depiction<br/>as one edit"]
    Add --> Draw["Draw the path, arrowhead and label"]
```

For a structural drawing, the command names the source and target by ID. It stores their direction, the authored description and the diagram’s routing choices. Moving a box later makes the presenter recalculate the points where the path meets the two borders. The same two participants can also appear in a dynamic diagram. There the command creates an ordered, diagram-local interaction with its own label. [Structural relationships](../features/structural-relationships.feature) · [Dynamic diagrams](../features/dynamic-diagrams.feature)

#### What Undo and Redo restore

```mermaid
flowchart TD
    Action["Accepted reversible action in this session"] --> Stack["Store one forward change and inverse<br/>Clear any previous Redo branch"]
    Stack --> Request{"Which command?"}
    Request -->|Undo| U["Take the latest Undo entry, if any"]
    Request -->|Redo| R["Take the latest Redo entry, if any"]
    U --> Found{"Entry available?"}
    R --> Found
    Found -->|No| Keep["Keep the drawing and history"]
    Found -->|Yes| Apply["Apply its inverse for Undo or forward change for Redo<br/>Move the entry to the opposite stack"]
    Apply --> Out["Advance the working revision and redraw affected diagrams"]
```

Undo reverses one accepted action across the affected drawings. Redo reapplies it until a new accepted edit clears that branch of history.

#### Desktop command and persistence flow

##### How the desktop host admits an agent edit

The coordinator runs one ordered queue per active model. File parsing, YAML serialisation and lint computation can execute in workers under pinned revisions. The coordinator puts user navigation, grant revocations and edits on the same queue. Any long preparation happens before the final gate. The socket and Electron preload expose named operations, never a generic command runner. At response delivery, the coordinator checks the still-live grant, session generation, selected model and permitted read scope again. Inspection can read an inactive diagram within the selected model. A “current scene” response must also match the active diagram and requested frame. If the model switches, the grant is revoked or a newer frame supersedes the one requested, the caller receives a scope or refresh error with no model content. The same delivery check applies to cached receipts, delayed frames and lint results.

```mermaid
flowchart TD
    Call["Agent sends an edit"] --> Grant{"Live grant for this model and operation?"}
    Grant -->|No| Deny["Return a scope error without model data"]
    Grant -->|Yes| Id{"Seen this action ID?"}
    Id -->|Same bytes| Receipt["Reuse the recorded outcome after checking live scope"]
    Id -->|Different bytes| Reject["Reject the reused ID"]
    Id -->|New| Gate{"At commit, do grant, model, target,<br/>navigation generation and revision match?"}
    Gate -->|No| Retry["Reject without applying · inspect before a new edit"]
    Gate -->|Yes| Apply["Apply once and record inverse and receipt"]
    Apply --> Publish["Request a frame and a guarded file save"]
    Publish --> Deliver{"Scope still permits delivery?"}
    Receipt --> Deliver
    Deliver -->|No| Deny
    Deliver -->|Yes| Result["Return the applied revision and actual frame and save status"]
```

**Agent contract.** The external client launches the installed stdio bridge. Desktop displays a connection request and binds approval to the running app, agent session and selected model. A no-model grant permits creating precisely the initial model and opens its blank context as part of that action. Reading any diagram of that model is allowed. The user controls the active model, follow mode and individual access grants. Opening another model or quitting invalidates outstanding grants. The bridge cannot select files, enumerate the library or start a service after app shutdown.

Tools cover model/diagram inspection, live scene and lint retrieval, creation and activation, element and relationship edits, layout/notation, ordered steps, deployment nodes/placements, impact preview and confirm. An edit envelope carries model ID, target drawing, base revision, navigation generation, operation, arguments and request ID. The actual session is transport-bound. The host verifies the grant, active target, navigation generation and revision at the commit point. A human navigation increments generation and pauses prior work. Follow permits deliberate navigation within the bound model. Once paused, automatic calls cannot re-enable following. Returning to the diagram or a user-approved one-shot resume grant enables a fresh submission after inspection. An old rejected envelope always stays rejected.

```mermaid
sequenceDiagram
    actor Architect
    participant Agent as External local agent
    participant Host as Desktop host
    participant File as Project file
    participant Editor as Desktop editor
    Agent->>Host: Inspect model, active diagram and revision
    Host-->>Agent: Recheck live scope before returning scene and revision
    alt Architect keeps target active and revision matches
        Agent->>Host: Place element with fresh request ID
        Host->>File: Publish only under current path generation and baseline
        Host->>Editor: Publish element and revision
        Editor-->>Host: Frame showing accepted revision
        Host-->>Agent: Accepted, revision and save status
    else Architect takes over before commit
        Architect->>Editor: Select another diagram
        Editor->>Host: Advance navigation generation
        Agent->>Host: Submit old target and generation
        Host-->>Agent: Inactive target, inspect before new edit
    end
```

The inspection response includes diagram-space rectangles, actual painted label bounds, z-order, visible arrow endpoints and occluded areas, tied to a specific frame and revision. A waiting agent can compare before and after placement and correct overlap without a screenshot or human layout intervention. The host reports an edit as presented only after the matching diagram and revision have been drawn. If a navigation or rendering failure interrupts presentation after commit, it returns the applied revision with presentation outstanding. Repainting never reapplies the edit. Batch alignment is one call and one undo. Freshly read state is required for retrying conflicts. A session receipt maps an accepted request ID and payload digest to its result. A duplicate delivery returns that receipt without reapplying after scope checks. User navigation or disconnect always wins over uncommitted work.

##### When a desktop save may replace a file

```mermaid
flowchart TD
    Work["Capture the immutable drawing and dirty sequence"] --> Lock["Enter this target’s serial publication section"]
    Lock --> Check{"Compare binding, generation, predecessor, file identity and baseline"}
    Check -->|Obsolete job| Drop["Retire the job · leave newer work alone"]
    Check -->|Disk mismatch or uncertain authority| Hold["Preserve disk and working drawing<br/>Pause autosave for resolution"]
    Check -->|Match| Stage["Stage and flush YAML beside the target"]
    Stage --> How{"Which target?"}
    How -->|New file| Create["Create only if still absent"]
    How -->|Existing file| Swap["Replace while retaining the actual displaced file"]
    Create --> Verify{"Installed and any displaced bytes verified?"}
    Swap --> Verify
    Verify -->|No or partial failure| Hold
    Verify -->|Yes| Done["Advance only this binding’s confirmed sequence<br/>Later edits stay dirty"]
```

**File authority.** On the first save, the author chooses the file with the operating system’s file picker. Each open editing session owns a random session ID, a monotonically increasing file generation, a target identified by canonical directory/name and observed file identity, a baseline digest, and a serial dirty sequence. Each accepted working revision gets its own sequence number. A save job captures the immutable drawing, session, generation, target, sequence and expected predecessor. Serialisation can run in parallel.

Publication runs in sequence in one critical section per target. When a job reaches the front of the queue, check the current session, generation, target, expected predecessor and on-disk baseline. A job following our own verified write expects that predecessor’s published identity and digest. Any mismatch stops publication. Stage and flush a same-directory candidate, preserve replaced bytes, and sync directory metadata where supported. For the first save, create the file only if the target does not already exist. A receipt advances the clean sequence only for the matching session/generation/path and successful sequence. Later dirty edits stay dirty.

##### Changing file authority

```mermaid
flowchart TD
    Start["Save As, reload, close or discard"] --> Freeze["Freeze new writes and edits<br/>Fence the old generation and retire queued jobs"]
    Freeze --> Entered{"Has a publisher crossed its commit point?"}
    Entered -->|Yes| Reconcile["Wait for the actual disk outcome<br/>Reconfirm a decision affected by it"]
    Entered -->|No| Choice{"Requested transition?"}
    Reconcile --> Choice
    Choice -->|Save As| Save["Publish the frozen drawing to the checked destination"]
    Save --> Verified{"Destination verified?"}
    Verified -->|Yes| Adopt["Adopt new binding and clean sequence"]
    Verified -->|No| Keep["Retain original binding and unsaved drawing"]
    Choice -->|Load disk| Read["Validate actual bytes before adopting a fresh session"]
    Choice -->|Close or discard| Close["Close only after confirmed save or explicit discard<br/>Return keeps the drawing open"]
```

**Save As, reload and close.** Before switching targets or discarding work, freeze new mutations and autosave dispatch for the session and reserve the transition under the same publication lock. Invalidate queued, failed-retry and staged jobs. If one publication already crossed its commit point, let it finish or reconcile the physical result before accepting the transition. A completed write now forms the original file’s last established baseline. Rotate the generation. Late workers may remove only their own temporary files. Their completions cannot rename a file, clear dirty state, append history or update either target. Revalidate the user’s decision if the resolved disk outcome changed the state they reviewed.

| Transition | Outcome after the publication fence |
| --- | --- |
| Save As | Capture the frozen working drawing. Publish to the distinct user-selected destination under its own path lock and baseline/overwrite confirmation. After verified success, adopt the new storage identity with the frozen content clean; later edits go only to the new path. Leave the original at its reconciled baseline. On failure keep the original path binding, unsaved working state and any prior autosave suspension. Surface Retry Save As / return to drawing; do not flush stale old-path jobs. |
| Load disk version | Read and validate the current original-file bytes under its target lock. Adopt a fresh session baseline, empty history and rotated grants only after validation and explicit acceptance of any lost working edits. If the file changed again or is incompatible, keep working state and keep autosave paused. |
| Discard, switch model, quit | Discard drops only work still unsaved when the fence completes. Close or switch after resolving save/discard/return. On return, start a fresh generation with the same working drawing. On close/reopen or a new model, use a fresh session ID even for the same file. No old completion can acquire the new binding. |
| Retry | Re-read current binding and baseline. Create a new job for the latest valid dirty revision of the current generation. A completed edit remains one history entry. Conflicting disk bytes require reload or Save As. |

Two Archie instances honour an interprocess writer lock keyed by canonical target in a host-local per-user lock store, with an additional file-identity check for aliases. Hold it from preflight through publish and verification. The returned receipt identifies the bytes Archie installed; a later writer may replace them before the session adopts that baseline. Archie rechecks the active binding after adoption, and the next save compares the receipt with the actual file under the lock before any write. A second process opened on old bytes acquires the lock, sees a changed baseline and enters conflict. If exclusive access or file identity is ambiguous, keep work in memory and offer Save As. A non-cooperating external program can still replace the target, which requires the displaced-file protection below. Forgetting a library entry removes its index record alone.

File notifications trigger early conflict detection, but cannot alone prevent an external writer from replacing the path between the final check and the rename. On supported local filesystems the native adapter uses an exchange or backup-preserving replacement to retain the actual displaced file. It checks that file against the expected fingerprint and reconciles the target after a partial OS error. If provenance is uncertain, it preserves both variants and leaves the current target in place.

With a known external change, freeze autosave before writing and offer Load disk or Save As. For a race during replacement, retain and identify the exact displaced external variant plus the in-memory drawing, freeze writes and require resolution. The adapter identifies the file at the original path from its observed identity and digest, including after a partial OS failure. A filesystem without these guarantees must surface the save limitation and preserve unsaved work for another location. Support for removable and network volumes depends on their replacement semantics. [Windows replacement and failure states](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilew) · [Linux rename and exchange](https://man7.org/linux/man-pages/man2/rename.2.html) · [Foundation platform exchange adapters](https://github.com/swiftlang/swift-corelibs-foundation/blob/main/Sources/Foundation/FileManager%2BPOSIX.swift)

When saving fails, the previous successful document remains recoverable and the current edit remains visible as unsaved. The session exposes the latest file operation result separately from accepted edits: operation, attempted session/revision, path, outcome, and persisted revision only when verified. A verified earlier write does not mark later edits as saved. Retrying persistence writes the current working revision without applying a second edit or history entry. An agent-created model awaiting first save has the same distinction. Closing while dirty offers return, save or explicit discard. A failed close-save retains the open session. An external reload validates a detached snapshot, renews the session baseline and invalidates old previews and grants.

#### Hosted accounts and interrupted work

In the single-region configuration shown, loss of the application instance or database primary interrupts hosted saves. A previously opened browser session with its shell and journal intact can continue editing and display the work as pending. The server reconciles that work against the stored revision when service returns. A database restore changes the commit epoch so a client cannot replay an old request into a restored model without resolving the conflict. [Browser recovery](#hosted-accounts-and-interrupted-work) · [Backup and restore](#security-observability-and-recovery)

Use managed OpenID Connect with authorisation code flow, state, nonce and PKCE. Archie creates an owner keyed by issuer and stable subject after sign-in. Use a short-lived, server-checked session in a Secure, HttpOnly, SameSite cookie. Account recovery belongs to the identity provider. Cookie-bearing writes require same-origin and anti-forgery checks. Every list, fetch, import, receipt, preview, confirm, write and delete checks the authenticated owner. Model IDs and request IDs confer no permission. A missing or foreign model returns the same response. The database role has only the necessary application permissions.

##### How the hosted service accepts a save

```mermaid
flowchart TD
    Req["Stored request reaches the service"] --> Auth{"Live owner, access and restore epoch valid?"}
    Auth -->|No| Guard["Deny access or return a restore conflict"]
    Auth -->|Yes| Lock["In one transaction, check the owner-scoped request ID"]
    Lock --> Seen{"Existing receipt?"}
    Seen -->|Same operation and digest| Replay["Return the original receipt after access checks"]
    Seen -->|Different payload| Bad["Reject ID reuse"]
    Seen -->|None| Base{"Under the model lock, does the base still match?"}
    Base -->|No| Conflict["Return conflict · preserve the branch and the server model"]
    Base -->|Yes| Good{"Every ordered change valid?"}
    Good -->|No| Roll["Reject the whole batch"]
    Good -->|Yes| Commit["Commit snapshot and receipt together<br/>Advance one revision per accepted action"]
```

**Hosted contract.** Each account owns model metadata indexed by owner and modification time. A model row contains owner, ID, display name, revision, schema version and current structured snapshot. Read returns snapshot plus opaque revision. A write supplies base revision, request ID, payload digest and one or more ordered forward commands from one browser branch.

The receipt key combines owner, operation scope and request ID. Retain receipts for the lifetime of the model and track their storage. Create, import and fork also use owner-scoped keys. The kernel validates the full batch before the database commits it.

##### Confirming deletion of a hosted model

```mermaid
flowchart TD
    Ask["Owner requests deletion"] --> Preview["Show model name and drawings<br/>Bind confirmation to owner, model and revision"]
    Preview --> Decide{"Author confirms?"}
    Decide -->|No| Keep["Keep the model"]
    Decide -->|Yes| Valid{"Same live owner, model and revision?"}
    Valid -->|No| Fail["Reject · refresh an authorised stale preview"]
    Valid -->|Yes| Delete["Remove the model atomically<br/>Prevent old requests from recreating it"]
```

Delete invalidates the model namespace and old saves cannot recreate it. Hosted deletion previews the model name and diagrams, then checks a confirmation token bound to owner, model and revision and atomically removes the model on confirmation. Cancelling preserves it. [PostgreSQL transaction behaviour](https://www.postgresql.org/docs/current/transaction-iso.html)

##### What survives a browser restart

```mermaid
stateDiagram-v2
    [*] --> Working: Edit in memory
    Working --> Working: Local write failed / retry or export
    Working --> Journalled: Local checkpoint committed
    Journalled --> InFlight: Authorised send of journalled request
    InFlight --> InFlight: Timeout or restart / replay stored request
    InFlight --> Conflicted: Server base advanced
    InFlight --> Confirmed: Matching receipt settled locally
    Confirmed --> Journalled: Next envelope committed for the pending tail
    Conflicted --> [*]: Owner resolves the retained branch
    Confirmed --> [*]: Confirmed through the latest edit
```

The browser can recover a change once its local journal transaction commits. After a timeout or restart it replays the stored request. A newer server revision leaves the pending work available for the owner to resolve.

##### Which edits a hosted acknowledgement clears

```mermaid
flowchart TD
    Edit["Working branch and pending actions"] --> Store{"Checkpoint and exact request committed locally?"}
    Store -->|No| Fail["Keep visible work unsaved and offer retry or YAML export"]
    Store -->|Yes| Send["When online and authorised, send the stored bytes and ID"]
    Send --> Reply{"Outcome?"}
    Reply -->|Unknown or local settlement failed| Replay["Retain the envelope for identical replay"]
    Replay --> Send
    Reply -->|Base conflict| Branch["Preserve the full branch and later actions"]
    Reply -->|Success| Match{"Current owner, session, lease, branch,<br/>request and covered prefix match?"}
    Match -->|No| Hold["Keep the journal and current view intact"]
    Match -->|Yes| Settle["Atomically advance the base and retire only that prefix"]
    Settle --> Tail{"Later actions waiting?"}
    Tail -->|Yes| Edit
    Tail -->|No| Done["Confirmed through the acknowledged action"]
```

**Recovery contract.** On opening a model online, cache the matching version of the public editor shell, fonts and worker, and persist the authorised account binding, base snapshot and revision. Each tab uses an independent random branch ID. The tab writes through an IndexedDB transaction before displaying an edit as locally recoverable. Its working record includes model ID, owner, branch ID, immutable branch generation, current writer-lease generation, original server revision, forward commands, visible state and immutable in-flight envelope when sending.

Multiple tabs keep separate branches and compete through server revision checks. An active writer lease with a fencing generation protects reopening the same branch. The IndexedDB transaction verifies that generation before mutation. A returning tab can acquire a fresh writer-lease generation without changing the frozen branch identity. When the author reopens the model, the editor offers the interrupted branches for that account and starts a new undo/redo history.

**Saving to the original.** Each branch has one ordinary save in flight. Later edits stay in a separate tail. A stale base preserves the entire local drawing and the original account copy. Rejected online work stays identifiable for conflict resolution.

###### When a conflicted browser drawing becomes a copy

```mermaid
stateDiagram-v2
    [*] --> Conflicted
    Conflicted --> Frozen: Owner names a copy and journal commits the request
    Frozen --> Frozen: Lost reply or restart / reconcile the same request
    Frozen --> Frozen: Export or fork a separate local draft
    Frozen --> Copied: Owner-bound receipt and frozen prefix match
    Frozen --> Conflicted: Durable rejection rules out a later commit
    Copied --> [*]
```

The editor freezes the source branch when the owner requests a copy. A lost reply leaves that branch frozen until a matching receipt confirms the copy or a durable rejection rules out a later commit.

##### How a copy receipt settles a frozen branch

```mermaid
flowchart TD
    Decide["Owner names a destination for the conflicted branch"] --> Freeze["Under the writer lease, freeze exact snapshot W,<br/>covered actions, destination and immutable request"]
    Freeze --> Durable{"Journal transaction committed?"}
    Durable -->|No| NoSend["Keep source · send nothing"]
    Durable -->|Yes| Send["Send or replay that request to the same destination"]
    Send --> Reply{"Outcome?"}
    Reply -->|Unknown| Wait["Keep W frozen · export or fork a separate local draft"]
    Wait -->|Original owner reconciles| Send
    Reply -->|Durable terminal rejection| Thaw["Allow the owner to choose again once a later commit is ruled out"]
    Reply -->|Receipt| Match{"Current owner, session, lease, frozen branch,<br/>destination, digest and exact prefix match?"}
    Match -->|No| Hold["Keep local work and navigation"]
    Match -->|Yes| Settle["Settle W in one transaction<br/>Preserve any independent draft and current navigation"]
```

**Freeze before sending.** When the owner names a destination, the current writer verifies the branch is conflicted. One IndexedDB transaction freezes its final sequence and stores the owner, source model, branch ID and generation, copied-through sequence, exact snapshot and digest, destination ID and name, create-action ID and request bytes. Only a committed transaction permits transmission.

| While the copy is pending | Outcome |
| --- | --- |
| Edit, Undo, Redo, delete or fork the same frozen branch | Every tab reports “copy pending”. Other branches remain editable. |
| Continue offline | The owner can export the frozen drawing as YAML or choose **Continue as a local draft**. One local transaction copies it to a fresh owner-bound branch and generation, with no server base, destination or upload. Publishing that draft requires a new explicit name, destination and key. Reconnection reconciles only the original request. |
| Timeout, restart or expired sign-in | The original owner regains the writer lease, authenticates and resends the stored request. An absent receipt leaves the outcome unknown while the first request could still commit. Navigation never creates a new request. |
| Sign out or switch account | Advance the account-session epoch. Recheck owner and epoch before displaying a private read, list, lint, save or copy result or writing it to IndexedDB. Discard late responses. The original owner can recover the outcome after signing back in. |

**Settle exactly one copy.** The server atomically creates the owner’s destination and a receipt bound to its action, destination and digest. Identical retries return that outcome. A destination ID cannot be reassigned. After deletion, an owner-scoped creation tombstone survives for the account lifetime to prevent resurrection.

One local transaction checks the current owner and writer lease, frozen branch and generation, destination and create-action IDs, digest and exact copied-through sequence. Only a matching receipt retires that frozen prefix and records the destination. A mismatch or unexpected tail preserves local data. The user’s current navigation and any independent draft survive a late reply.

A definitive authenticated rejection can unlock the drawing only when the service durably rules out a later commit for that same request. An ambiguous send, revoked access or expired session leaves it frozen and available to its owner for inspection or export. If an already-created destination was later deleted, retain local data and ask the owner to choose a new destination.

```mermaid
sequenceDiagram
    actor Author
    participant Web as Web editor
    participant Journal as Browser work store
    participant API as Hosted application
    participant DB as Private model store
    Author->>Web: Edit while disconnected
    Web->>Journal: Commit branch and pending command
    Web-->>Author: Show pending change
    Author->>Web: Reopen offline
    Web->>Journal: Recover branch and reset session history
    Web->>API: Reconnect and submit saved envelope
    API->>DB: Check owner, receipt and base in one transaction
    alt Same base, or receipt matches this delivery
        DB-->>API: Committed revision and receipt
        API-->>Web: Acknowledge only committed prefix
        Web->>Journal: Advance base and preserve remaining tail
    else Another session advanced the model
        API-->>Web: Conflict with current revision
        Web-->>Author: Keep pending branch and offer independent copy
        Author->>Web: Choose destination and name
        Web->>Journal: Freeze exact branch and envelope before send
        Web->>API: Create copy with durable action and destination keys
        API->>DB: Commit owner-bound copy and receipt once
        API-->>Web: Return matching creation receipt
        Web->>Journal: Retire frozen branch in one guarded transaction
    end
```

Only the previously authenticated browser profile with its local account binding can recover interrupted work offline. The offline store is private to that profile and origin. A shared OS/browser profile is a shared local trust boundary. Explicit sign-out immediately locks local recovery and clears credentials. Before abandoning pending edits, offer export or retention locked to the owner until online reauthentication. An unresolved creation envelope always survives in owner-locked storage for reconciliation. A different signed-in user cannot see the prior branch. An expired server session prevents upload until the original owner signs in again. Remote revocation cannot invalidate already downloaded bytes while offline. Server-side deletion cannot be reversed implicitly by a pending save. A valid former owner can preserve a local export or create a deliberately independent copy in their own account after authentication.

Precache the offline shell including its navigation fallback before claiming that an interrupted session can reopen. Keep the previous compatible shell while it owns pending work. Request persistent browser storage where available. On quota failure keep the visible working state, clearly distinguish it from durable local work, offer immediate editable export and avoid closing silently. Clearing or evicting the journal removes the browser’s recovery checkpoint. After the tab closes, the account retains only the changes the server committed. [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) · [Service worker lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) · [Browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

### Model, file and editing contracts

| Data and owner | Proposed representation and invariant |
| --- | --- |
| Model kernel | Versioned data document with name, model theme, elements, relationships and diagrams. Stable author-selectable, model-unique textual IDs for elements and relationships. Keys stay stable on rename or reparenting. Generate a readable unique default when omitted. Maintain maps by ID, containment owner and incoming references. Each model has one context drawing, one structural drawing per owning system, container or component, created on demand even for neighbouring systems. |
| Semantic graph | Typed elements own their responsibilities, technologies, code constructs and containment. Relations own source, target, label, communication and optional explicit parent relation ID. Checked containment and arrow-parent graphs are acyclic. A component move preserves its ID and code drawing. Flag detail whose boundary meaning changed. Removing a summary arrow detaches surviving children while preserving their own children and endpoints. |
| Diagram-local content | A diagram owns title, scope, key, selection of shared IDs, geometry, z-order, arrow route and label anchors, notes and visual groups. Each named landscape has its own membership. Each dynamic drawing fixes its presentation at creation, with numbered arrows between freely positioned participants or messages on lifelines. It stores ordered step IDs with independent participants and labels, even for repeated endpoints. One drawing per named environment stores its node hierarchy, infrastructure, placements, scoped counts and links. Counts multiply along repeated hosts. Removing a drawing leaves its referenced architectural participants intact. |
| Scene and notation | The scene combines stored model facts, depicted IDs and local styles against the chosen bundled theme. An explicit local override precedes theme defaults. Generate a key from used symbols with stable notation keys and author text overrides. Represent contrast-independent meanings through labels, shapes and line styles. Expansion computes transient collision displacements from authored coordinates. A deliberate move becomes an authored coordinate and clears that displacement. Store authored expansion state for reopening a collapsed boundary. |
| Portable file | One UTF-8 YAML document with format identifier, schema version, model and all diagram collections. References use textual IDs. All geometry has documented diagram-space units and explicit direction, path control points, label anchors and coordinates. Committed author content and locally supplied theme version travel together. Host account, access grants, OS paths, outbox, working revisions and undo/redo histories stay in runtime stores. Newly imported copies get a fresh library/model storage identity while preserving internal references. |
| Native IO | Restricted YAML 1.2. Reject duplicate keys, unsupported tags, aliases, unknown content-bearing fields, broken references and incompatible versions with field paths. Keep migrations in memory and guard the first replacement. [Detached file validation](#opening-or-importing-a-portable-model) preserves the open model on failure. |
| History and revision | A session revision is opaque to callers and changes on each applied action including undo/redo. Store one labelled reversible change set per completed gesture or successful mutating agent call. Drag previews, reads, navigation, stale calls and cancellation do not consume undo. Undo reverts one entry across all affected drawings. Redo replays it until a new branch edit clears redo. Opening a new session always starts fresh history. A recovered branch carries pending edit descriptions and forward state, never prior undo entries. |

#### What expansion changes on the canvas

```mermaid
flowchart TD
    Open["Expand a structural boundary"] --> Children["Show its children and detailed arrows"]
    Children --> Offset["Derive temporary offsets where neighbours need room"]
    Offset --> Input{"While expanded"}
    Input -->|Deliberate move| Author["Write the new local position<br/>Clear the moved depiction’s offset"]
    Author --> Input
    Input -->|Collapse| Close["Drop remaining temporary offsets<br/>Show authored positions and summary arrows"]
```

Expansion preserves authored positions and arrow endpoints. See [in-place expansion](adr/0003-expand-the-c4-hierarchy-in-place.md).

#### How the diagram key follows the drawing

```mermaid
flowchart TD
    Drawing["Visible depictions and arrows"] --> Theme["Apply the versioned theme and each local override"]
    Theme --> Entries["Collect the symbols, arrow directions and line styles used"]
    Entries --> Text["Match an entry by its stable notation key<br/>Keep the author’s wording where provided"]
    Text --> Paint["Render the key beside the drawing and in its export"]
```

A stable notation key keeps the author’s wording attached to the matching symbol or line style when the drawing changes. The exported drawing includes the same key.

#### Opening or importing a portable model

```mermaid
flowchart TD
    Bytes["Open or import YAML"] --> Parse["Bound the read and parse into a detached candidate"]
    Parse --> Schema{"Readable data and supported schema?"}
    Schema -->|No| Reject["Report the failing field or version<br/>Keep the source and current session"]
    Schema -->|Yes| Move["Apply any supported lossless migrations"]
    Move --> Valid{"IDs, references, geometry, structure<br/>and rendition packs valid?"}
    Valid -->|No| Reject
    Valid -->|Yes| Current{"Still the requested open or import?"}
    Current -->|No| Drop["Drop the superseded result"]
    Current -->|Yes| Mode{"Operation?"}
    Mode -->|Open| Open["Install the validated document under its file binding"]
    Mode -->|Import| Copy["Create an independent model with the same internal IDs"]
```

The file reader keeps its candidate separate until validation succeeds. A malformed reference prevents opening. An unfinished label remains editable and appears in lint. [Portable file scenarios](../features/portable-models.feature)

#### Removing a depiction or deleting an element

```mermaid
flowchart TD
    Start["Author chooses a removal operation"] --> Scope{"Where does it apply?"}
    Scope -->|This drawing| Local["Remove the depiction and dependent local details"]
    Scope -->|Entire model| Impact["Find descendants, owned drawings and incoming references"]
    Impact --> Preview["Show affected items and bind confirmation to this revision"]
    Preview --> Decision{"Confirmed by the same actor<br/>with scope and revision still valid?"}
    Decision -->|No| Keep["Keep the model intact<br/>Refresh the preview if stale"]
    Decision -->|Yes| All["Delete the confirmed set across the model"]
    All --> Undo["Record one reversible change"]
    Local --> Undo
```

The deletion preview lists owned drawings, descendants, relationships, steps, placements and depictions. Its token binds the actor, model, base revision and impact digest. A confirmed deletion records the entire inverse for Undo. Alignment, spacing and group movement each apply to the selected depictions in one action. Ungrouping removes their membership and preserves their positions. Pan and zoom change only the viewport.

A container depiction can store an optional `size: { width, height }` in its placement, in diagram units. The same container may have a different size in another drawing. With no size, the editor uses its standard card width and content-based height. Existing v1 files need no conversion; earlier strict v1 builds may reject files containing the new optional field. Zoom and pan are editor state and are not saved to the file.

Selection is editor state. Shift-select or use Shift+Enter on placed cards, then drag a member or use Edit to align left or distribute horizontally. The authority validates the named depictions and applies the full selection as one undoable edit. Other drawings sharing those elements retain their positions.

#### Rendering a view for export

```mermaid
flowchart TD
    Requested["Author chooses diagram, format and scale"] --> Scene["Freeze the accepted scene, title and key<br/>Exclude selection and drag previews"]
    Scene --> Format{"Format?"}
    Format -->|SVG| Vector["Emit self-contained paths, shapes and text geometry"]
    Format -->|PNG| Raster["Rasterise at the requested resolution"]
    Format -->|PDF| Page["Fit or paginate at the chosen physical scale and margins"]
    Vector --> Good{"Output complete within available resources?"}
    Raster --> Good
    Page --> Good
    Good -->|Yes| Write["Deliver the complete view export"]
    Good -->|No| Fail["Report the failure and retain existing output"]
```

Export uses the accepted scene’s title, scope, key, line breaks, label anchors, arrowheads, icons, clipping bounds and fonts. The exporter writes sanitised, self-contained SVG, rasterises PNG in tiles, or fits vector shapes and embedded text to PDF pages at the chosen scale and margins. If resources run short, the renderer reports the failure before replacing an existing export. Lint identifies the diagram, item, rule and explanation. Missing notation, unclear arrows and missing technology descriptions remain visible while saving and exporting. Authors can explicitly mark a technology undecided. [YAML 1.2.2](https://yaml.org/spec/1.2.2/)

Each portable model records the exact bundled theme, icon and font-pack IDs and their versions. Each supported reader ships the packs needed for files it claims to preserve, including historical glyph metrics and export embedding rights. Import verifies those references before activating the model. An unknown or unavailable pack produces a compatibility error with the source and current model intact. It cannot silently substitute a local system font or a newer theme.

### Security, observability and recovery

- Use sandboxed desktop renderers with context isolation, disabled Node integration, restrictive content security policy, no untrusted navigation, named preload methods and main-process sender checks. Never load project-supplied scripts, HTML, URLs, SVG scripts or custom executable themes. Import treats every text field as data. Use versioned, bundled icons. Local MCP is available only through the approved running desktop session. Desktop telemetry, if adopted separately, is optional and has no bearing on offline editing. [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security)
- Release metadata pins the schema, renderer assets and kernel. A writer can emit a new format only when the hosted reader supports it. An older client that cannot preserve newer content refuses the write. A rollback therefore requires a reader for every format already stored. The service worker retains a compatible shell while its branches have pending work. Desktop packages are signed.
- Engineering operates the hosted service, with infrastructure secrets held outside client bundles. Record request latency, database write/lock wait, conflict and duplicate receipt counts, render/serialisation times, journal errors, failed saves and build/schema numbers. Exclude model contents, identifiers chosen by authors, file paths, account secrets and screenshots. Count unrelated model activity separately from revision conflicts. Alert on increasing save failures, authentication failures across accounts, exhausted DB connections, backup lag and backup restoration failures. Guard private records with least privilege, encrypted transport, encrypted storage and audited operational access.
- Bound request bytes, parsing depth, memory and processing time by measured resources. Separate version incompatibility, validation, stale revision, unauthorised session, disk conflict, local unsaved work, quota exhaustion and temporary dependency failure in client status. Use backoff for transient reads and identical in-flight writes. Human decisions resolve revision and file conflicts. No new autosave or remote call is created by treating an old rejected command as fresh.
- Hosted backups retain owner bindings, model snapshots, schema and write receipts at a consistent recovery point. Restoration uses an isolated environment. Before it serves requests, ownership and snapshot integrity must hold and the service must adopt a new commit epoch. Requests from the previous epoch return a recovery conflict. Their browser branches remain available for export or an independent copy. Backup retention, acceptable data loss and recovery time are open service constraints.

#### Returning a restored hosted database to service

This section describes the required cutover design. See the [restore rehearsal and current limitation](hosted-restore.md) before serving writes from a restored database.

```mermaid
flowchart TD
    Backup["Consistent backup of owners, snapshots and receipts"] --> Isolate["Restore in isolation"]
    Isolate --> Verify{"Ownership and snapshot integrity verified?"}
    Verify -->|No| Hold["Keep the restore out of service"]
    Verify -->|Yes| Epoch["Issue a new commit epoch before serving writes"]
    Epoch --> Old{"Request from before the restore?"}
    Old -->|Yes| Conflict["Return a recovery conflict<br/>Keep the browser branch for resolution"]
    Old -->|No| Gate["Use the normal owner, receipt and base checks"]
```

The restored database can accept writes after ownership and snapshot checks pass and the service issues a new commit epoch. An old browser request then yields a conflict so the author can recover their pending work.

## Risks and Decisions

| Risk | Impact | Mitigation or validation | Owner and trigger |
| --- | --- | --- | --- |
| Browser rendering and print | The shared scene fixes geometry and font assets. Browser text layout, marker clipping and PDF pagination can still produce visible differences across supported engines. | Compare the same signed-off drawing in each supported browser and PDF output. | Design and QA · when setting browser support |
| Desktop volume semantics | A supported volume must allow the native adapter to identify the installed file and preserve displaced bytes. Where the outcome is ambiguous, autosave pauses and the working drawing remains available for Save As. | Check baseline identity and retained displaced bytes on each supported volume. | Engineering · on adding a supported volume |
| Browser profile privacy and retention | People sharing an unlocked OS/browser profile share its offline trust boundary. Quota failure limits new durable edits. Eviction can remove existing local work. The Product Owner owns the supported-browser policy. | Check quota failure and owner-bound offline reopen. | Product Owner and QA · when setting browser support |
| Desktop package size and memory | Bundled Chromium fixes the desktop engine version but adds a runtime to distribute, patch and load. The project has no agreed package or memory ceiling. | Measure packaged size and working memory on target machines. | Engineering · if a footprint limit is adopted |
| Snapshot throughput and format history | Full-snapshot writes scale with model size. The Product Owner’s workload and recovery targets determine the capacity required. Historical theme and font packs remain dependencies of every schema the readers support. | Compare real save rates and retained packs with service targets. | Engineering and Product Owner · when sizing production |

| Decision or open question | Rationale and alternatives | State and reference |
| --- | --- | --- |
| Production runtime | Electron and Next.js share the React and SVG editor and browser text controls. | [ADR 0012](adr/0012-use-chromium-and-nextjs.md) |
| Supported platforms and operating limits | Browser storage, file semantics, workload and recovery targets determine which guarantees each build can deliver. | Open with the Product Owner. [Release qualification](release/v1-qualification-matrix.md) |

## Appendices

### Capacity and operating cost

The renderer loads the active scene and its visible expansion. It derives other scenes on demand, indexes references across its diagrams, processes pointer previews locally and serialises off the UI thread. Reversible patches share model structure across history entries. The largest active drawing determines rendering work. The complete model determines snapshot size, including inactive diagrams. The source scenarios include models with 20 and 120 inactive diagrams. [Working-model scenarios](../features/working-models.feature)

For example, 50 active models averaging 2 MiB, each with one completed edit every ten seconds, produce five hosted writes per second. The API receives compact commands, but PostgreSQL rewrites about 10 MiB/s of logical model data before logging, indexes, compression and backups. On desktop, one completed edit per second to a 2 MiB file stages about 2 MiB/s plus reads and flushes. A multi-select gesture commits once when released. The product specifies no numerical latency target.

Hosted cost depends on application and database instance size, stored models and receipts, retained logs and backups, outbound traffic and identity usage. Desktop distribution adds signing, three platform packages and Chromium update bandwidth. Whole-model snapshots keep a single revision and recovery boundary at the cost of write amplification. The region, workload and retention policy are open.

### Requirement traceability

Story numbers match the [scenario index](../features/README.md).

| Story | Design mechanism | Source |
| --- | --- | --- |
| 1 | Structural owner index, navigator and transient expansion offsets | [ADR 0003](adr/0003-expand-the-c4-hierarchy-in-place.md) |
| 2 | Explicit relation parent IDs and preserved surviving children | [ADR 0004](adr/0004-group-child-arrows-under-a-parent-arrow.md) |
| 3 | Model-scoped ID plus independent named drawings, ordered dynamic steps and environment placements | [ADR 0001](adr/0001-keep-each-diagram-self-contained.md) · [ADR 0009](adr/0009-preserve-component-identity-when-moving-between-containers.md) · [ADR 0010](adr/0010-keep-dynamic-interactions-local-to-their-diagram.md) |
| 4 | Shared scene geometry, local path/label anchors, groups, notes and atomic selection commands | [Canvas layout](../features/canvas-layout.feature) |
| 5 | Bundled theme, depiction overrides and diagram-local generated/edited key | [Notation and keys](../features/notation-and-keys.feature) |
| 6 | Diagram-scoped lint and immutable export scene | [Lint and export](../features/lint-and-export.feature) |
| 7 | Local removal versus impact-previewed model closure and one reversible change | [ADR 0008](adr/0008-distinguish-view-removal-from-architecture-deletion.md) |
| 8 | Local MCP bridge, scoped tools, displayed revision and geometry inspection | [ADR 0002](adr/0002-expose-diagrams-to-agents-through-mcp.md) |
| 9 | Commit-time model/diagram/generation checks and one-shot resume | [Agent session](../features/agent-session.feature) |
| 10 | Whole-model comparison and ordered inverse patches | [ADR 0005](adr/0005-reject-stale-agent-edits.md) · [ADR 0007](adr/0007-undo-each-mcp-edit-separately.md) |
| 11 | User path, native guarded replace and separate dirty state | [Desktop files](../features/desktop-files.feature) |
| 12 | Owner-scoped transaction, durable account-bound branch and offline shell | [ADR 0011](adr/0011-host-the-web-editor-and-preserve-work-during-disconnection.md) |
| 13 | Versioned self-contained YAML and detached validation | [ADR 0006](adr/0006-transfer-diagrams-by-export-and-import.md) |
