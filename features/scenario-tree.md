# Archie scenario tree

Start at **Launch Archie**. A dark node names a place in the workflow. A rectangle names a Gherkin scenario. Dotted branches show the data rows of a Scenario Outline. Forks represent alternatives, and paths that reach the same editing state join. The branches describe possible use, so an architect can save, review or share a partial model at any level.

Open the [rendered scenario tree](scenario-tree.svg) for one zoomable canvas, or open the [Mermaid source](scenario-tree.mmd). The diagrams below show the same connections in smaller sections. Scenario nodes link to their Gherkin source where the renderer supports links. Each section also has ordinary links to its feature files.

## Follow the architect

| Starting point | Follow the branches |
| --- | --- |
| A new model | [Launch and open a model](#launch-and-open-a-model) → [Draw the system context](#draw-the-system-context) → [Draw the containers](#draw-the-containers) → [Draw the components](#draw-the-components) → [Draw the code and reopen the design](#draw-the-code-and-reopen-the-design) |
| An existing drawing | [Navigate and expand an existing design](#navigate-and-expand-an-existing-design) · [Connect structural levels](#connect-structural-levels) · [Work on a larger model](#work-on-a-larger-model) |
| Other views of the same model | [Choose supporting diagrams](#choose-supporting-diagrams) · [Draw a landscape](#draw-a-landscape) · [Draw dynamic interactions](#draw-dynamic-interactions) · [Draw deployments](#draw-deployments) |
| Edit or publish at any level | [Arrange the canvas](#arrange-the-canvas) · [Explain notation and theme](#explain-notation-and-theme) · [Review and publish](#review-and-publish) · [Maintain shared elements](#maintain-shared-elements) · [Remove a depiction or retire an element](#remove-a-depiction-or-retire-an-element) · [Use edit history](#use-edit-history) |
| Close, reopen, transfer or recover | [Save and recover desktop files](#save-and-recover-desktop-files) · [Manage a hosted model and recover pending work](#manage-a-hosted-model-and-recover-pending-work) · [Transfer an editable model](#transfer-an-editable-model) |
| Work with an external agent | [Connect and direct the desktop agent](#connect-and-direct-the-desktop-agent) · [Watch the agent design and check its work](#watch-the-agent-design-and-check-its-work) |

## Launch and open a model

Desktop can start offline. A signed-out web visitor can register, sign in or recover access. Both editors reach the same visual authoring workflow.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_launchApp(["Launch Archie"]):::stage
    n_desktop(["Desktop entry"]):::stage
    n_hosted(["Web entry"]):::stage
    n_launch1["Launch the installed app for the first time on #60;platform#62;"]
    n_launch2["Launch with an existing local model"]
    n_desktopFiles(["Work with a local file"]):::stage
    n_mcp(["Work with a local desktop agent"]):::stage
    n_c1["Start a proposed system without source code"]
    n_model(["Model open in the visual editor"]):::stage
    n_launch3["Open the web app while signed out"]
    n_launch4["Open the web app with an existing sign-in"]
    n_account1["Register without an invitation"]
    n_account2["Sign in to a previously used account"]
    n_account3["Refuse credentials that do not authenticate the owner"]
    n_account4["Recover access to existing models"]
    n_account9["Deny access while signed out"]
    n_library(["Private web library"]):::stage
    n_account5["Create a named private model"]
    n_account6["Open the saved content from the library"]
    n_online(["Manage or recover hosted work"]):::stage
    n_session4["A hosted account does not grant an agent an editing session"]
    n_context(["Draw a system context"]):::stage
    n_navigate(["Navigate an existing hierarchy"]):::stage
    n_support(["Add supporting diagrams"]):::stage
    n_relationships(["Detail a structural relationship"]):::stage
    n_appearance(["Arrange and explain a drawing"]):::stage
    n_review(["Review or publish a diagram"]):::stage
    n_evolve(["Revise model elements or remove them"]):::stage
    n_history(["Inspect or reverse an edit"]):::stage
    n_transfer(["Share or open a model file"]):::stage
    n_largeModel(["Work with a larger model"]):::stage
    n_launch1ex1["platform = Windows"]:::example
    n_launch1ex2["platform = macOS"]:::example
    n_launch1ex3["platform = Linux"]:::example
    n_launchApp --> n_desktop
    n_launchApp --> n_hosted
    n_desktop --> n_launch1
    n_desktop --> n_launch2
    n_launch1 --> n_desktopFiles
    n_launch1 --> n_mcp
    n_launch2 --> n_desktopFiles
    n_launch2 --> n_mcp
    n_launch1 --> n_c1
    n_c1 --> n_model
    n_launch2 --> n_model
    n_hosted --> n_launch3
    n_hosted --> n_launch4
    n_launch3 --> n_account1
    n_launch3 --> n_account2
    n_launch3 --> n_account3
    n_launch3 --> n_account4
    n_launch3 --> n_account9
    n_account1 --> n_library
    n_account2 --> n_library
    n_account4 --> n_library
    n_launch4 --> n_library
    n_library --> n_account5
    n_library --> n_account6
    n_library --> n_online
    n_account5 --> n_model
    n_account6 --> n_model
    n_launch4 --> n_session4
    n_model --> n_context
    n_model --> n_navigate
    n_model --> n_support
    n_model --> n_relationships
    n_model --> n_appearance
    n_model --> n_review
    n_model --> n_evolve
    n_model --> n_history
    n_model --> n_transfer
    n_model --> n_largeModel
    n_launch1 -.-> n_launch1ex1
    n_launch1 -.-> n_launch1ex2
    n_launch1 -.-> n_launch1ex3
    click n_launch1 "app-launch.feature#L3"
    click n_launch2 "app-launch.feature#L16"
    click n_c1 "c4-hierarchy.feature#L3"
    click n_launch3 "app-launch.feature#L24"
    click n_launch4 "app-launch.feature#L30"
    click n_account1 "hosted-accounts.feature#L3"
    click n_account2 "hosted-accounts.feature#L8"
    click n_account3 "hosted-accounts.feature#L13"
    click n_account4 "hosted-accounts.feature#L18"
    click n_account9 "hosted-accounts.feature#L45"
    click n_account5 "hosted-accounts.feature#L25"
    click n_account6 "hosted-accounts.feature#L30"
    click n_session4 "agent-session.feature#L20"
    click n_launch1ex1 "app-launch.feature#L12"
    click n_launch1ex2 "app-launch.feature#L13"
    click n_launch1ex3 "app-launch.feature#L14"
```

[app-launch.feature](app-launch.feature) · [c4-hierarchy.feature](c4-hierarchy.feature) · [hosted-accounts.feature](hosted-accounts.feature) · [agent-session.feature](agent-session.feature)

## Draw the system context

On the blank context canvas, place a person, a focal system and a neighbouring system. Label the directed relationships. The architect can expand either system.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_context(["Draw a system context"]):::stage
    n_c3["Place the proposed focal system on a blank context diagram"]
    n_c4["Place a person on the context diagram"]
    n_c2["Describe a person and their interaction with the focal system"]
    n_c5["Add a neighbouring software system"]
    n_c6["Connect the focal system to a neighbouring system"]
    n_c7["Drill into the focal system for the first time"]
    n_container(["Draw containers inside a software system"]):::stage
    n_c8["Drill into a neighbouring system in the same context"]
    n_c9["Draw the first container in an empty system"]
    n_c23["Reopen a system's existing container diagram"]
    n_c24["Describe communication between an application and its store"]
    n_context --> n_c3
    n_c3 --> n_c4
    n_c4 --> n_c2
    n_c2 --> n_c5
    n_c5 --> n_c6
    n_c6 --> n_c7
    n_c7 --> n_container
    n_c6 --> n_c8
    n_c8 --> n_c9
    n_c8 --> n_c23
    n_c9 --> n_c24
    click n_c3 "c4-hierarchy.feature#L15"
    click n_c4 "c4-hierarchy.feature#L20"
    click n_c2 "c4-hierarchy.feature#L8"
    click n_c5 "c4-hierarchy.feature#L25"
    click n_c6 "c4-hierarchy.feature#L30"
    click n_c7 "c4-hierarchy.feature#L35"
    click n_c8 "c4-hierarchy.feature#L41"
    click n_c9 "c4-hierarchy.feature#L48"
    click n_c23 "c4-hierarchy.feature#L125"
    click n_c24 "c4-hierarchy.feature#L132"
```

[c4-hierarchy.feature](c4-hierarchy.feature)

## Draw the containers

Inside the system boundary, draw an application and a data store. Label their connection and its protocol, then detail the relationship to the neighbouring system. Double-click the application to draw its components.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_container(["Draw containers inside a software system"]):::stage
    n_c10["Describe an application inside its system boundary"]
    n_c11["Add a data store alongside an application"]
    n_c12["Label a directed relationship between containers"]
    n_c13["Detail a cross-boundary relationship on the container diagram"]
    n_c14["Drill into a container with no components"]
    n_component(["Draw components inside a container"]):::stage
    n_container --> n_c10
    n_c10 --> n_c11
    n_c11 --> n_c12
    n_c12 --> n_c13
    n_c13 --> n_c14
    n_c14 --> n_component
    click n_c10 "c4-hierarchy.feature#L55"
    click n_c11 "c4-hierarchy.feature#L60"
    click n_c12 "c4-hierarchy.feature#L65"
    click n_c13 "c4-hierarchy.feature#L70"
    click n_c14 "c4-hierarchy.feature#L77"
```

[c4-hierarchy.feature](c4-hierarchy.feature)

## Draw the components

Inside a container, describe the responsibilities of two components. Show their collaboration through a named interface and connect one component to a store outside the boundary.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_component(["Draw components inside a container"]):::stage
    n_c15["Place the first component inside its container"]
    n_c16["Add a second component and describe its responsibility"]
    n_c17["Connect components through a named interface"]
    n_c18["Connect a component to a container outside its boundary"]
    n_c19["Drill into a component with no code elements"]
    n_code(["Draw a component's code view"]):::stage
    n_component --> n_c15
    n_c15 --> n_c16
    n_c16 --> n_c17
    n_c17 --> n_c18
    n_c18 --> n_c19
    n_c19 --> n_code
    click n_c15 "c4-hierarchy.feature#L83"
    click n_c16 "c4-hierarchy.feature#L88"
    click n_c17 "c4-hierarchy.feature#L93"
    click n_c18 "c4-hierarchy.feature#L98"
    click n_c19 "c4-hierarchy.feature#L105"
```

[c4-hierarchy.feature](c4-hierarchy.feature)

## Draw the code and reopen the design

Draw an interface with an operation, a class with an attribute, and the implements relationship between them. The reopen scenario traces all four levels in the model the architect actually drew.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_code(["Draw a component's code view"]):::stage
    n_c20["Draw an interface with an operation signature"]
    n_c21["Draw a class with an attribute"]
    n_c22["Connect the implementing class to its interface"]
    n_endtoend1["Reopen a saved model and trace its hierarchy from system context to code"]
    n_c27["Design an interface before implementing a component"]
    n_c28["Use a relational design for a component"]
    n_c29["Use functions and types for a component"]
    n_code --> n_c20
    n_c20 --> n_c21
    n_c21 --> n_c22
    n_c22 --> n_endtoend1
    n_code --> n_c27
    n_code --> n_c28
    n_code --> n_c29
    click n_c20 "c4-hierarchy.feature#L110"
    click n_c21 "c4-hierarchy.feature#L115"
    click n_c22 "c4-hierarchy.feature#L120"
    click n_endtoend1 "architect-journey.feature#L6"
    click n_c27 "c4-hierarchy.feature#L152"
    click n_c28 "c4-hierarchy.feature#L159"
    click n_c29 "c4-hierarchy.feature#L165"
```

[c4-hierarchy.feature](c4-hierarchy.feature) · [architect-journey.feature](architect-journey.feature)

## Navigate and expand an existing design

The navigator can jump directly to a structural or supporting diagram. Going up one level follows the hierarchy. The collapse examples check the positions of surrounding elements.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_navigate(["Navigate an existing hierarchy"]):::stage
    n_c23["Reopen a system's existing container diagram"]
    n_c25["Inspect components inside one container"]
    n_c26["Double-click a component to reach its single code diagram"]
    n_c33["Return directly to authored code from the navigator"]
    n_c34["Reach a supporting diagram directly through the navigator"]
    n_expand(["Expand or collapse a structural boundary"]):::stage
    n_c31["Go up from components to containers"]
    n_c30["Go up exactly one level"]
    n_c32["Go up from containers to system context"]
    n_c35["Restore an element displaced by expansion"]
    n_c36["Preserve a deliberate move made while expanded"]
    n_navigate --> n_c23
    n_navigate --> n_c25
    n_navigate --> n_c26
    n_navigate --> n_c33
    n_navigate --> n_c34
    n_navigate --> n_expand
    n_c25 --> n_c31
    n_c26 --> n_c30
    n_c30 --> n_c31
    n_c31 --> n_c32
    n_expand --> n_c35
    n_expand --> n_c36
    click n_c23 "c4-hierarchy.feature#L125"
    click n_c25 "c4-hierarchy.feature#L139"
    click n_c26 "c4-hierarchy.feature#L146"
    click n_c33 "c4-hierarchy.feature#L185"
    click n_c34 "c4-hierarchy.feature#L190"
    click n_c31 "c4-hierarchy.feature#L175"
    click n_c30 "c4-hierarchy.feature#L170"
    click n_c32 "c4-hierarchy.feature#L180"
    click n_c35 "c4-hierarchy.feature#L197"
    click n_c36 "c4-hierarchy.feature#L202"
```

[c4-hierarchy.feature](c4-hierarchy.feature)

## Connect structural levels

An architect can group detailed arrows under a summary, follow them into deeper levels, and undo a deletion of the summary.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_relationships(["Detail a structural relationship"]):::stage
    n_arr1["Expand a system to see the authored detail of a parent arrow"]
    n_arr2["Assign two distinct connections to the same parent"]
    n_arr4["Collapse preserves the summary"]
    n_arr3["Trace a child relationship one level deeper"]
    n_arr6["Keep the detailed connection without its former parent"]
    n_arr5["Reopen the boundary after saving it collapsed"]
    n_arr7["Undo restores the parent and its original grouping"]
    n_relationships --> n_arr1
    n_arr1 --> n_arr2
    n_arr1 --> n_arr4
    n_arr2 --> n_arr3
    n_arr2 --> n_arr6
    n_arr4 --> n_arr5
    n_arr6 --> n_arr7
    click n_arr1 "structural-relationships.feature#L3"
    click n_arr2 "structural-relationships.feature#L10"
    click n_arr4 "structural-relationships.feature#L24"
    click n_arr3 "structural-relationships.feature#L17"
    click n_arr6 "structural-relationships.feature#L36"
    click n_arr5 "structural-relationships.feature#L30"
    click n_arr7 "structural-relationships.feature#L44"
```

[structural-relationships.feature](structural-relationships.feature)

## Choose supporting diagrams

Create supporting diagrams from any open model. The shared-rename example checks how both dynamic styles and both deployments describe the same architecture.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_support(["Add supporting diagrams"]):::stage
    n_landscape(["Draw a landscape"]):::stage
    n_dynamic(["Draw a dynamic diagram"]):::stage
    n_deploy(["Draw a deployment diagram"]):::stage
    n_endtoend2["Propagate a container rename across structural, dynamic and deployment diagrams"]
    n_support --> n_landscape
    n_support --> n_dynamic
    n_support --> n_deploy
    n_support --> n_endtoend2
    click n_endtoend2 "architect-journey.feature#L20"
```

[architect-journey.feature](architect-journey.feature)

## Draw a landscape

Choose a scope and existing participants, connect them, and manage the named drawings independently.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_landscape(["Draw a landscape"]):::stage
    n_land1["Create the first landscape from the existing context"]
    n_land2["Create a second landscape with a narrower scope"]
    n_land3["Connect systems on a landscape"]
    n_land5["Rename the landscape while retaining its participants"]
    n_land4["Reopen a renamed landscape with its authored layout"]
    n_land6["Remove a landscape without retiring its systems"]
    n_land7["Undo deletion of a landscape with an authored layout"]
    n_landscape --> n_land1
    n_land1 --> n_land2
    n_land1 --> n_land3
    n_land1 --> n_land5
    n_land5 --> n_land4
    n_land2 --> n_land6
    n_land6 --> n_land7
    click n_land1 "landscapes.feature#L3"
    click n_land2 "landscapes.feature#L9"
    click n_land3 "landscapes.feature#L15"
    click n_land5 "landscapes.feature#L26"
    click n_land4 "landscapes.feature#L20"
    click n_land6 "landscapes.feature#L31"
    click n_land7 "landscapes.feature#L37"
```

[landscapes.feature](landscapes.feature)

## Draw dynamic interactions

Choose numbered arrows or sequence lifelines. A message belongs to its dynamic diagram and can exist without a structural arrow.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_dynamic(["Draw a dynamic diagram"]):::stage
    n_dyn1["Create a dynamic diagram with numbered arrows"]
    n_dyn3["Create a second dynamic diagram with lifelines"]
    n_dyn2["The style of an existing dynamic diagram is fixed"]
    n_dyn6["Create an interaction absent from the container diagram"]
    n_dyn7["Use the same two participants twice"]
    n_dyn12["Introduce a new system as an interaction participant"]
    n_dyn8["Reorder a numbered interaction without moving its participants"]
    n_dyn10["Edit a dynamic message independently of a static arrow"]
    n_dyn11["Remove one of several messages between the same participants"]
    n_dyn5["Draw the first sequence message between shared participants"]
    n_dyn4["Reopen a saved diagram in its original style"]
    n_dyn9["Reorder a sequence by its message order"]
    n_dyn13["Rename a dynamic diagram"]
    n_dyn14["Delete a dynamic diagram"]
    n_dyn15["Undo deletion of a dynamic diagram"]
    n_dynamic --> n_dyn1
    n_dynamic --> n_dyn3
    n_dyn1 --> n_dyn2
    n_dyn1 --> n_dyn6
    n_dyn6 --> n_dyn7
    n_dyn6 --> n_dyn12
    n_dyn7 --> n_dyn8
    n_dyn7 --> n_dyn10
    n_dyn7 --> n_dyn11
    n_dyn3 --> n_dyn5
    n_dyn5 --> n_dyn4
    n_dyn5 --> n_dyn9
    n_dyn5 --> n_dyn13
    n_dyn13 --> n_dyn14
    n_dyn14 --> n_dyn15
    click n_dyn1 "dynamic-diagrams.feature#L3"
    click n_dyn3 "dynamic-diagrams.feature#L14"
    click n_dyn2 "dynamic-diagrams.feature#L8"
    click n_dyn6 "dynamic-diagrams.feature#L31"
    click n_dyn7 "dynamic-diagrams.feature#L38"
    click n_dyn12 "dynamic-diagrams.feature#L68"
    click n_dyn8 "dynamic-diagrams.feature#L43"
    click n_dyn10 "dynamic-diagrams.feature#L55"
    click n_dyn11 "dynamic-diagrams.feature#L62"
    click n_dyn5 "dynamic-diagrams.feature#L26"
    click n_dyn4 "dynamic-diagrams.feature#L20"
    click n_dyn9 "dynamic-diagrams.feature#L50"
    click n_dyn13 "dynamic-diagrams.feature#L77"
    click n_dyn14 "dynamic-diagrams.feature#L83"
    click n_dyn15 "dynamic-diagrams.feature#L89"
```

[dynamic-diagrams.feature](dynamic-diagrams.feature)

## Draw deployments

Describe each environment with nodes, deployed instances, infrastructure connections and replica counts. Counts and placement are specific to that environment.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_deploy(["Draw a deployment diagram"]):::stage
    n_dep1["Start the first environment for the authored design"]
    n_dep2["Draw the host for the application"]
    n_dep5["Add a deployment diagram for a second environment"]
    n_dep13["Rename a deployment diagram"]
    n_dep3["Nest an application runtime inside a host"]
    n_dep4["Place an infrastructure node in an environment"]
    n_dep7["A named environment has only one deployment drawing"]
    n_dep8["Deploy an instance of an entire system"]
    n_dep6["Place a container instance in a nested execution environment"]
    n_dep9["Connect infrastructure to a deployment node"]
    n_dep10["Count replicas on specified hosts"]
    n_dep11["Change a replica count in one environment"]
    n_dep12["Move one individually placed replica"]
    n_dep14["Delete an environment's drawing"]
    n_dep15["Restore environment-specific placements"]
    n_deploy --> n_dep1
    n_dep1 --> n_dep2
    n_dep2 --> n_dep5
    n_dep2 --> n_dep13
    n_dep5 --> n_dep3
    n_dep5 --> n_dep4
    n_dep5 --> n_dep7
    n_dep5 --> n_dep8
    n_dep3 --> n_dep6
    n_dep4 --> n_dep9
    n_dep6 --> n_dep10
    n_dep6 --> n_dep11
    n_dep6 --> n_dep12
    n_dep5 --> n_dep14
    n_dep14 --> n_dep15
    click n_dep1 "deployment-diagrams.feature#L3"
    click n_dep2 "deployment-diagrams.feature#L8"
    click n_dep5 "deployment-diagrams.feature#L23"
    click n_dep13 "deployment-diagrams.feature#L71"
    click n_dep3 "deployment-diagrams.feature#L13"
    click n_dep4 "deployment-diagrams.feature#L18"
    click n_dep7 "deployment-diagrams.feature#L36"
    click n_dep8 "deployment-diagrams.feature#L42"
    click n_dep6 "deployment-diagrams.feature#L29"
    click n_dep9 "deployment-diagrams.feature#L47"
    click n_dep10 "deployment-diagrams.feature#L52"
    click n_dep11 "deployment-diagrams.feature#L59"
    click n_dep12 "deployment-diagrams.feature#L65"
    click n_dep14 "deployment-diagrams.feature#L77"
    click n_dep15 "deployment-diagrams.feature#L83"
```

[deployment-diagrams.feature](deployment-diagrams.feature)

## Arrange the canvas

Reposition, resize, route and label elements. Perform a group or selection edit, undo an alignment or add a note.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_appearance(["Arrange and explain a drawing"]):::stage
    n_geometry(["Lay out the diagram"]):::stage
    n_style(["Choose notation and theme"]):::stage
    n_draw1["Move one depiction of a shared system"]
    n_draw2["Resize a container in its drawing"]
    n_draw3["Add detail without disturbing an authored arrangement"]
    n_draw4["Pan to another part of a drawing"]
    n_draw5["Zoom in to read a label"]
    n_draw6["Choose the route of an arrow on the drawing"]
    n_draw8["Translate several elements by the same offset"]
    n_draw12["Group elements visually without changing their architectural owner"]
    n_draw13["Add an explanatory note"]
    n_draw7["Move a relationship label clear of another box"]
    n_draw9["Align selected containers"]
    n_draw10["Distribute selected containers evenly"]
    n_draw11["Undo a multi-element alignment together"]
    n_draw14["Move a labelled visual group as one unit"]
    n_draw15["Ungroup without losing members or connections"]
    n_draw6ex1["route = straight"]:::example
    n_draw6ex2["route = angled"]:::example
    n_draw6ex3["route = curved"]:::example
    n_appearance --> n_geometry
    n_appearance --> n_style
    n_geometry --> n_draw1
    n_geometry --> n_draw2
    n_geometry --> n_draw3
    n_geometry --> n_draw4
    n_geometry --> n_draw5
    n_geometry --> n_draw6
    n_geometry --> n_draw8
    n_geometry --> n_draw12
    n_geometry --> n_draw13
    n_draw6 --> n_draw7
    n_draw8 --> n_draw9
    n_draw8 --> n_draw10
    n_draw9 --> n_draw11
    n_draw12 --> n_draw14
    n_draw12 --> n_draw15
    n_draw6 -.-> n_draw6ex1
    n_draw6 -.-> n_draw6ex2
    n_draw6 -.-> n_draw6ex3
    click n_draw1 "canvas-layout.feature#L3"
    click n_draw2 "canvas-layout.feature#L9"
    click n_draw3 "canvas-layout.feature#L14"
    click n_draw4 "canvas-layout.feature#L20"
    click n_draw5 "canvas-layout.feature#L25"
    click n_draw6 "canvas-layout.feature#L31"
    click n_draw8 "canvas-layout.feature#L50"
    click n_draw12 "canvas-layout.feature#L73"
    click n_draw13 "canvas-layout.feature#L79"
    click n_draw7 "canvas-layout.feature#L43"
    click n_draw9 "canvas-layout.feature#L56"
    click n_draw10 "canvas-layout.feature#L61"
    click n_draw11 "canvas-layout.feature#L67"
    click n_draw14 "canvas-layout.feature#L84"
    click n_draw15 "canvas-layout.feature#L90"
    click n_draw6ex1 "canvas-layout.feature#L39"
    click n_draw6ex2 "canvas-layout.feature#L40"
    click n_draw6ex3 "canvas-layout.feature#L41"
```

[canvas-layout.feature](canvas-layout.feature)

## Explain notation and theme

Set the diagram title and scope, apply model-wide theme defaults, override individual depictions and explain the notation in the diagram key.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_style(["Choose notation and theme"]):::stage
    n_theme1["Change theme across two diagrams"]
    n_theme5["Distinguish an external participant by its border and icon"]
    n_theme6["Give a structural diagram its title and scope"]
    n_theme7["Apply a custom line style to a relationship"]
    n_theme8["Generate a key scoped to the current diagram"]
    n_theme2["Override a colour in a single diagram"]
    n_theme3["Preserve an explicit relationship colour when switching themes"]
    n_theme4["Restore the active theme's colour on an element"]
    n_theme9["Provide the author's meaning for a line style"]
    n_theme10["Explain a project abbreviation"]
    n_theme11["Preserve the meaning of a diagram without colour cues"]
    n_style --> n_theme1
    n_style --> n_theme5
    n_style --> n_theme6
    n_style --> n_theme7
    n_style --> n_theme8
    n_theme1 --> n_theme2
    n_theme1 --> n_theme3
    n_theme2 --> n_theme4
    n_theme7 --> n_theme9
    n_theme8 --> n_theme9
    n_theme8 --> n_theme10
    n_theme8 --> n_theme11
    click n_theme1 "notation-and-keys.feature#L3"
    click n_theme5 "notation-and-keys.feature#L27"
    click n_theme6 "notation-and-keys.feature#L33"
    click n_theme7 "notation-and-keys.feature#L38"
    click n_theme8 "notation-and-keys.feature#L43"
    click n_theme2 "notation-and-keys.feature#L9"
    click n_theme3 "notation-and-keys.feature#L15"
    click n_theme4 "notation-and-keys.feature#L22"
    click n_theme9 "notation-and-keys.feature#L50"
    click n_theme10 "notation-and-keys.feature#L55"
    click n_theme11 "notation-and-keys.feature#L60"
```

[notation-and-keys.feature](notation-and-keys.feature)

## Review and publish

Review findings on the current diagram, resolve them or publish work with known findings. The export examples cover every specified output format.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_review(["Review or publish a diagram"]):::stage
    n_lint1["Report an unlabelled relationship only in its own diagram"]
    n_lint2["Identify missing diagram notation"]
    n_lint3["Identify an unexplained visual convention"]
    n_lint4["Identify an incomplete architectural element"]
    n_lint5["Identify a missing communication mechanism"]
    n_lint9["Publish an unfinished diagram with its appearance and key"]
    n_lint10["Export the displayed level of detail"]
    n_lint7["Clear a finding by correcting the drawing"]
    n_lint8["Save work that still has findings"]
    n_lint6["Record a technology decision as undecided"]
    n_lint2ex1["detail = title"]:::example
    n_lint2ex2["detail = scope"]:::example
    n_lint4ex1["detail = name"]:::example
    n_lint4ex2["detail = responsibility"]:::example
    n_lint4ex3["detail = technology"]:::example
    n_lint9ex1["format = SVG"]:::example
    n_lint9ex2["format = PNG"]:::example
    n_lint9ex3["format = PDF"]:::example
    n_review --> n_lint1
    n_review --> n_lint2
    n_review --> n_lint3
    n_review --> n_lint4
    n_review --> n_lint5
    n_review --> n_lint9
    n_review --> n_lint10
    n_lint1 --> n_lint7
    n_lint1 --> n_lint8
    n_lint4 --> n_lint6
    n_lint2 -.-> n_lint2ex1
    n_lint2 -.-> n_lint2ex2
    n_lint4 -.-> n_lint4ex1
    n_lint4 -.-> n_lint4ex2
    n_lint4 -.-> n_lint4ex3
    n_lint9 -.-> n_lint9ex1
    n_lint9 -.-> n_lint9ex2
    n_lint9 -.-> n_lint9ex3
    click n_lint1 "lint-and-export.feature#L3"
    click n_lint2 "lint-and-export.feature#L10"
    click n_lint3 "lint-and-export.feature#L20"
    click n_lint4 "lint-and-export.feature#L25"
    click n_lint5 "lint-and-export.feature#L37"
    click n_lint9 "lint-and-export.feature#L60"
    click n_lint10 "lint-and-export.feature#L76"
    click n_lint7 "lint-and-export.feature#L47"
    click n_lint8 "lint-and-export.feature#L53"
    click n_lint6 "lint-and-export.feature#L42"
    click n_lint2ex1 "lint-and-export.feature#L17"
    click n_lint2ex2 "lint-and-export.feature#L18"
    click n_lint4ex1 "lint-and-export.feature#L33"
    click n_lint4ex2 "lint-and-export.feature#L34"
    click n_lint4ex3 "lint-and-export.feature#L35"
    click n_lint9ex1 "lint-and-export.feature#L72"
    click n_lint9ex2 "lint-and-export.feature#L73"
    click n_lint9ex3 "lint-and-export.feature#L74"
```

[lint-and-export.feature](lint-and-export.feature)

## Maintain shared elements

A diagram can reference an existing model element. Shared facts and component ownership can change while diagram-specific presentation survives.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_evolve(["Revise model elements or remove them"]):::stage
    n_identityEdit(["Create, reuse or change an element"]):::stage
    n_deletion(["Remove from a drawing or delete from the model"]):::stage
    n_identity1["Create a new system with a chosen identifier"]
    n_identity2["Reuse an author-chosen element identifier"]
    n_identity3["Choose a readable identifier for a relationship"]
    n_identity8["Move a component used by another diagram"]
    n_identity4["Rename a shared element across structural, dynamic and deployment drawings"]
    n_identity5["Preserve each diagram's layout while revising a shared fact"]
    n_identity6["Update a technology shared by two depictions"]
    n_identity7["Change the endpoint of a shared architectural relationship"]
    n_identity9["Identify affected relationship detail after a move"]
    n_identity10["Undo a component relocation with its detail intact"]
    n_evolve --> n_identityEdit
    n_evolve --> n_deletion
    n_identityEdit --> n_identity1
    n_identityEdit --> n_identity2
    n_identityEdit --> n_identity3
    n_identityEdit --> n_identity8
    n_identity2 --> n_identity4
    n_identity2 --> n_identity5
    n_identity2 --> n_identity6
    n_identity3 --> n_identity7
    n_identity8 --> n_identity9
    n_identity8 --> n_identity10
    click n_identity1 "model-identity.feature#L3"
    click n_identity2 "model-identity.feature#L8"
    click n_identity3 "model-identity.feature#L14"
    click n_identity8 "model-identity.feature#L45"
    click n_identity4 "model-identity.feature#L19"
    click n_identity5 "model-identity.feature#L26"
    click n_identity6 "model-identity.feature#L33"
    click n_identity7 "model-identity.feature#L38"
    click n_identity9 "model-identity.feature#L55"
    click n_identity10 "model-identity.feature#L61"
```

[model-identity.feature](model-identity.feature)

## Remove a depiction or retire an element

Choose the extent of a deletion, review its impact, then cancel, confirm or undo. The desktop agent can also confirm a reviewed deletion.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_deletion(["Remove from a drawing or delete from the model"]):::stage
    n_retire1["Remove a participant from one dynamic diagram"]
    n_retire2["Remove a deployment placement without retiring the container"]
    n_retire3["Preview deletion of an entire system"]
    n_retire5["Confirm deletion of a container and its descendants"]
    n_retire4["Decline deletion after seeing the impact"]
    n_retire6["Confirm deletion of the reviewed system"]
    n_retire7["Undo a model-wide deletion in one step"]
    n_sessionControl(["Direct the agent session"]):::stage
    n_retire8["Agent confirms the reviewed impact from the active diagram"]
    n_deletion --> n_retire1
    n_deletion --> n_retire2
    n_deletion --> n_retire3
    n_deletion --> n_retire5
    n_retire3 --> n_retire4
    n_retire3 --> n_retire6
    n_retire6 --> n_retire7
    n_sessionControl --> n_retire8
    click n_retire1 "removal-and-deletion.feature#L3"
    click n_retire2 "removal-and-deletion.feature#L11"
    click n_retire3 "removal-and-deletion.feature#L26"
    click n_retire5 "removal-and-deletion.feature#L38"
    click n_retire4 "removal-and-deletion.feature#L32"
    click n_retire6 "removal-and-deletion.feature#L45"
    click n_retire7 "removal-and-deletion.feature#L52"
    click n_retire8 "removal-and-deletion.feature#L60"
```

[removal-and-deletion.feature](removal-and-deletion.feature)

## Use edit history

Session history covers human and agent edits of the active model. Desktop and web conflicts have separate examples under their platform branches.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_history(["Inspect or reverse an edit"]):::stage
    n_hist1["One completed drag creates one undoable action"]
    n_hist5["A new edit clears Redo"]
    n_hist7["Histories are scoped to the model"]
    n_sessionControl(["Direct the agent session"]):::stage
    n_hist2["Undo the last MCP call before the preceding human edit"]
    n_hist3["Separate editing calls can be undone separately"]
    n_hist6["Reading the model does not displace the latest edit"]
    n_hist10["Reject a desktop agent's stale edit even on a different element"]
    n_hist11["Reject the entire stale canvas edit on desktop"]
    n_hist4["Restore the most recently undone agent edit"]
    n_hist13["Retry after reading the new revision"]
    n_desktopFiles(["Work with a local file"]):::stage
    n_localHistory(["Inspect desktop session history"]):::stage
    n_hist8["Reopen a saved desktop model with fresh histories"]
    n_online(["Manage or recover hosted work"]):::stage
    n_webHistory(["Inspect hosted session history"]):::stage
    n_hist9["Reopen a hosted model with fresh histories"]
    n_hist12["Reject a stale save from another web session"]
    n_history --> n_hist1
    n_history --> n_hist5
    n_history --> n_hist7
    n_sessionControl --> n_hist2
    n_sessionControl --> n_hist3
    n_sessionControl --> n_hist6
    n_sessionControl --> n_hist10
    n_sessionControl --> n_hist11
    n_hist2 --> n_hist4
    n_hist10 --> n_hist13
    n_desktopFiles --> n_localHistory
    n_localHistory --> n_hist8
    n_online --> n_webHistory
    n_webHistory --> n_hist9
    n_webHistory --> n_hist12
    click n_hist1 "history-and-conflicts.feature#L3"
    click n_hist5 "history-and-conflicts.feature#L28"
    click n_hist7 "history-and-conflicts.feature#L38"
    click n_hist2 "history-and-conflicts.feature#L9"
    click n_hist3 "history-and-conflicts.feature#L15"
    click n_hist6 "history-and-conflicts.feature#L33"
    click n_hist10 "history-and-conflicts.feature#L56"
    click n_hist11 "history-and-conflicts.feature#L64"
    click n_hist4 "history-and-conflicts.feature#L21"
    click n_hist13 "history-and-conflicts.feature#L76"
    click n_hist8 "history-and-conflicts.feature#L44"
    click n_hist9 "history-and-conflicts.feature#L50"
    click n_hist12 "history-and-conflicts.feature#L70"
```

[history-and-conflicts.feature](history-and-conflicts.feature)

## Save and recover desktop files

Choose the first save location, edit in place, make an independent copy or reopen from the library. External changes and failed saves lead to distinct recovery choices.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_desktopFiles(["Work with a local file"]):::stage
    n_file1["First save without an account or internet"]
    n_file6["Forget a library entry without deleting its file"]
    n_file7["Reopen a local model from the library"]
    n_model(["Model open in the visual editor"]):::stage
    n_file2["Autosave a completed canvas edit to the original project file"]
    n_file4["Save As writes the authored model to a new path"]
    n_file8["Preserve an externally replaced file"]
    n_file11["Report a failed autosave without corrupting the original"]
    n_file5["Save As leaves an independent original"]
    n_file9["Load the external version after a disk conflict"]
    n_file10["Save open work separately after an external replacement"]
    n_file12["Recover by retrying a failed save"]
    n_file13["Recover to another location while the original remains unwritable"]
    n_saveFailure(["Close with unsaved work"]):::stage
    n_file14["Return to the drawing on closing with unsaved work"]
    n_file15["Save outstanding work on close"]
    n_file16["Explicitly discard outstanding work on close"]
    n_live(["Watch the agent draw or check its work"]):::stage
    n_file3["Autosave a completed local agent edit offline"]
    n_file1ex1["platform = Windows"]:::example
    n_file1ex2["platform = macOS"]:::example
    n_file1ex3["platform = Linux"]:::example
    n_desktopFiles --> n_file1
    n_desktopFiles --> n_file6
    n_desktopFiles --> n_file7
    n_file7 --> n_model
    n_file1 --> n_file2
    n_file1 --> n_file4
    n_file1 --> n_file8
    n_file1 --> n_file11
    n_file4 --> n_file5
    n_file8 --> n_file9
    n_file8 --> n_file10
    n_file11 --> n_file12
    n_file11 --> n_file13
    n_file11 --> n_saveFailure
    n_saveFailure --> n_file14
    n_saveFailure --> n_file15
    n_saveFailure --> n_file16
    n_live --> n_file3
    n_file1 -.-> n_file1ex1
    n_file1 -.-> n_file1ex2
    n_file1 -.-> n_file1ex3
    click n_file1 "desktop-files.feature#L3"
    click n_file6 "desktop-files.feature#L36"
    click n_file7 "desktop-files.feature#L42"
    click n_file2 "desktop-files.feature#L15"
    click n_file4 "desktop-files.feature#L25"
    click n_file8 "desktop-files.feature#L48"
    click n_file11 "desktop-files.feature#L66"
    click n_file5 "desktop-files.feature#L31"
    click n_file9 "desktop-files.feature#L54"
    click n_file10 "desktop-files.feature#L59"
    click n_file12 "desktop-files.feature#L72"
    click n_file13 "desktop-files.feature#L79"
    click n_file14 "desktop-files.feature#L85"
    click n_file15 "desktop-files.feature#L90"
    click n_file16 "desktop-files.feature#L96"
    click n_file3 "desktop-files.feature#L20"
    click n_file1ex1 "desktop-files.feature#L11"
    click n_file1ex2 "desktop-files.feature#L12"
    click n_file1ex3 "desktop-files.feature#L13"
```

[desktop-files.feature](desktop-files.feature)

## Manage a hosted model and recover pending work

The owner controls hosted models. During a disconnection, edits remain available in the browser; reconnecting either saves them or lets the owner preserve a conflicting copy.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_online(["Manage or recover hosted work"]):::stage
    n_account7["Keep a completed online edit in the owner's account"]
    n_account8["Deny another account access to a private model"]
    n_account10["Protect another owner's model from changes"]
    n_account11["Preview deletion of a hosted model"]
    n_account12["Keep a hosted model when its owner cancels"]
    n_account13["Remove the whole model after confirmation"]
    n_web1["Continue editing an open diagram offline"]
    n_web2["Recover pending edits after closing the disconnected tab"]
    n_web3["Save pending edits after reconnection"]
    n_web4["Detect a conflict when another session changed the stored model"]
    n_web5["Resolve a reconnection conflict by saving an independent model"]
    n_online --> n_account7
    n_online --> n_account8
    n_online --> n_account10
    n_online --> n_account11
    n_account11 --> n_account12
    n_account11 --> n_account13
    n_account7 --> n_web1
    n_web1 --> n_web2
    n_web1 --> n_web3
    n_web1 --> n_web4
    n_web2 --> n_web3
    n_web2 --> n_web4
    n_web4 --> n_web5
    click n_account7 "hosted-accounts.feature#L35"
    click n_account8 "hosted-accounts.feature#L40"
    click n_account10 "hosted-accounts.feature#L50"
    click n_account11 "hosted-accounts.feature#L55"
    click n_account12 "hosted-accounts.feature#L61"
    click n_account13 "hosted-accounts.feature#L66"
    click n_web1 "web-recovery.feature#L3"
    click n_web2 "web-recovery.feature#L9"
    click n_web3 "web-recovery.feature#L16"
    click n_web4 "web-recovery.feature#L23"
    click n_web5 "web-recovery.feature#L30"
```

[hosted-accounts.feature](hosted-accounts.feature) · [web-recovery.feature](web-recovery.feature)

## Transfer an editable model

Export one file, open or import it across platforms and continue independently. Check readable contents, compatibility, preserved layout and how failed imports affect existing work.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_transfer(["Share or open a model file"]):::stage
    n_send1["Export the active model as an editable handoff"]
    n_send11["Open a model from a supported earlier file format"]
    n_send12["Reject malformed YAML without replacing a working model"]
    n_send13["Reject content the current release cannot preserve"]
    n_send2["Read architectural meaning and geometry from the native YAML"]
    n_send3["Import a desktop file into a private web account"]
    n_send4["Open a web export on a different offline desktop"]
    n_send8["Share a model whose diagrams have lint findings"]
    n_send5["Preserve relationship detail and element geometry across transfer"]
    n_send6["Preserve local appearance on the return trip"]
    n_send7["Preserve placement and replica counts across transfer"]
    n_send9["Develop an imported copy independently"]
    n_send10["Keep session history out of a shared file"]
    n_transfer --> n_send1
    n_transfer --> n_send11
    n_transfer --> n_send12
    n_transfer --> n_send13
    n_send1 --> n_send2
    n_send1 --> n_send3
    n_send1 --> n_send4
    n_send1 --> n_send8
    n_send3 --> n_send5
    n_send3 --> n_send6
    n_send3 --> n_send7
    n_send3 --> n_send9
    n_send3 --> n_send10
    click n_send1 "portable-models.feature#L3"
    click n_send11 "portable-models.feature#L82"
    click n_send12 "portable-models.feature#L87"
    click n_send13 "portable-models.feature#L94"
    click n_send2 "portable-models.feature#L9"
    click n_send3 "portable-models.feature#L18"
    click n_send4 "portable-models.feature#L33"
    click n_send8 "portable-models.feature#L64"
    click n_send5 "portable-models.feature#L40"
    click n_send6 "portable-models.feature#L49"
    click n_send7 "portable-models.feature#L58"
    click n_send9 "portable-models.feature#L70"
    click n_send10 "portable-models.feature#L76"
```

[portable-models.feature](portable-models.feature)

## Connect and direct the desktop agent

Start with an empty desktop session or choose an open model. Direct the active drawing, leave follow mode, resume deliberately or disconnect.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_mcp(["Work with a local desktop agent"]):::stage
    n_session1["Connect the agent to the architect's chosen open model"]
    n_session2["Start a model from requirements alone"]
    n_sessionControl(["Direct the agent session"]):::stage
    n_session3["First save of the agent-created model uses the user's file choice"]
    n_session5["Inspect an inactive diagram of the current model"]
    n_session6["Deny access to an unopened library model"]
    n_session7["Refuse an edit outside the active model"]
    n_session8["Follow the agent into its next existing diagram"]
    n_session9["Create the next drawing in the active model"]
    n_session15["Disconnect one agent while keeping the model open"]
    n_session18["Quitting desktop Archie ends the local connection"]
    n_live(["Watch the agent draw or check its work"]):::stage
    n_session19["Take over navigation while an agent is drawing"]
    n_session10["Reject an edit aimed at the drawing the user left"]
    n_session11["An automatic retry cannot take back the canvas"]
    n_session12["Returning to the drawing does not replay a rejected edit"]
    n_session14["Resume in the old diagram on explicit user instruction"]
    n_session13["Resume with a newly submitted edit"]
    n_session16["Refuse a disconnected agent's next edit"]
    n_session17["Continue human editing after disconnection"]
    n_mcp --> n_session1
    n_mcp --> n_session2
    n_session1 --> n_sessionControl
    n_session2 --> n_sessionControl
    n_session2 --> n_session3
    n_sessionControl --> n_session5
    n_sessionControl --> n_session6
    n_sessionControl --> n_session7
    n_sessionControl --> n_session8
    n_sessionControl --> n_session9
    n_sessionControl --> n_session15
    n_sessionControl --> n_session18
    n_sessionControl --> n_live
    n_session8 --> n_session19
    n_session19 --> n_session10
    n_session10 --> n_session11
    n_session10 --> n_session12
    n_session10 --> n_session14
    n_session12 --> n_session13
    n_session14 --> n_session13
    n_session15 --> n_session16
    n_session15 --> n_session17
    click n_session1 "agent-session.feature#L3"
    click n_session2 "agent-session.feature#L8"
    click n_session3 "agent-session.feature#L15"
    click n_session5 "agent-session.feature#L25"
    click n_session6 "agent-session.feature#L32"
    click n_session7 "agent-session.feature#L38"
    click n_session8 "agent-session.feature#L44"
    click n_session9 "agent-session.feature#L50"
    click n_session15 "agent-session.feature#L94"
    click n_session18 "agent-session.feature#L110"
    click n_session19 "agent-session.feature#L116"
    click n_session10 "agent-session.feature#L62"
    click n_session11 "agent-session.feature#L69"
    click n_session12 "agent-session.feature#L75"
    click n_session14 "agent-session.feature#L87"
    click n_session13 "agent-session.feature#L81"
    click n_session16 "agent-session.feature#L100"
    click n_session17 "agent-session.feature#L105"
```

[agent-session.feature](agent-session.feature)

## Watch the agent design and check its work

The agent draws on the active desktop canvas, controls layout and can inspect a visual error, correct it and check again.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_live(["Watch the agent draw or check its work"]):::stage
    n_agent1["Design from a brief without human layout edits"]
    n_agent2["Show the first element while the design is still underway"]
    n_agent3["Lay out an application in a system boundary"]
    n_agent6["Place a shared system on a landscape"]
    n_agent7["Draw runtime behaviour"]
    n_agent8["Draw a deployment"]
    n_agent9["Re-route an arrow and place its label"]
    n_agent10["Annotate a drawing"]
    n_agent11["Preserve group membership when arranging a drawing"]
    n_agent12["Align multiple elements through one MCP editing call"]
    n_agent13["Detect an obscured element in a diagram with no missing labels"]
    n_agent15["Read the same diagram-scoped lint finding as the author"]
    n_agent4["Draw component relationships"]
    n_agent5["Design a component internally without reading code"]
    n_agent14["Verify a correction through a fresh inspection"]
    n_live --> n_agent1
    n_live --> n_agent2
    n_live --> n_agent3
    n_live --> n_agent6
    n_live --> n_agent7
    n_live --> n_agent8
    n_live --> n_agent9
    n_live --> n_agent10
    n_live --> n_agent11
    n_live --> n_agent12
    n_live --> n_agent13
    n_live --> n_agent15
    n_agent3 --> n_agent4
    n_agent4 --> n_agent5
    n_agent13 --> n_agent14
    click n_agent1 "agent-drawing.feature#L7"
    click n_agent2 "agent-drawing.feature#L18"
    click n_agent3 "agent-drawing.feature#L23"
    click n_agent6 "agent-drawing.feature#L40"
    click n_agent7 "agent-drawing.feature#L45"
    click n_agent8 "agent-drawing.feature#L50"
    click n_agent9 "agent-drawing.feature#L55"
    click n_agent10 "agent-drawing.feature#L60"
    click n_agent11 "agent-drawing.feature#L65"
    click n_agent12 "agent-drawing.feature#L70"
    click n_agent13 "agent-drawing.feature#L77"
    click n_agent15 "agent-drawing.feature#L89"
    click n_agent4 "agent-drawing.feature#L30"
    click n_agent5 "agent-drawing.feature#L35"
    click n_agent14 "agent-drawing.feature#L82"
```

[agent-drawing.feature](agent-drawing.feature)

## Work on a larger model

Repeat navigation, saving and live drawing with more diagrams. Desktop file and agent examples use their respective platform entry points.

```mermaid
flowchart TD
    classDef stage fill:#15465c,color:#fff,stroke:#10384b
    classDef example fill:#f1f5f9,color:#263544,stroke:#8395a5,stroke-dasharray:3 3
    n_largeModel(["Work with a larger model"]):::stage
    n_large1["Navigate directly within a populated model"]
    n_desktopFiles(["Work with a local file"]):::stage
    n_large2["Save a layout edit without losing unrelated diagrams"]
    n_live(["Watch the agent draw or check its work"]):::stage
    n_large3["Show live progress while the rest of a large model is inactive"]
    n_large1ex1["count = 20"]:::example
    n_large1ex2["count = 120"]:::example
    n_largeModel --> n_large1
    n_desktopFiles --> n_large2
    n_live --> n_large3
    n_large1 -.-> n_large1ex1
    n_large1 -.-> n_large1ex2
    click n_large1 "working-models.feature#L6"
    click n_large2 "working-models.feature#L17"
    click n_large3 "working-models.feature#L23"
    click n_large1ex1 "working-models.feature#L14"
    click n_large1ex2 "working-models.feature#L15"
```

[working-models.feature](working-models.feature)
