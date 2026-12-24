# Archie v1 acceptance scenarios

[Follow the scenario tree from app launch](scenario-tree.md) or open the [rendered SVG](scenario-tree.svg) or [Mermaid source](scenario-tree.mmd). The tree includes every named scenario and every example row.

[Launching Archie](app-launch.feature) covers first launch on Windows, macOS, and Linux, opening a saved model while the desktop app is closed, and opening the web app while signed in or signed out.

These Gherkin files specify the observable behaviour in the [Archie v1 product specification](../docs/specs/archie-v1.md). A **Model** is the saved architecture. A **Diagram** is one drawing inside it. Each scenario starts from its own model, account, file, or desktop session. The scenarios describe Archie operations in C4 terms. Names such as “System A” distinguish elements when identity, placement or direction affects the result.

## Trace an architect's first drawing

On desktop, launch Archie offline and create a model. On web, register or sign in and create a model in the private library. Both paths start on an empty system context. Follow the same model through all four levels.

| Drawing | Architect's action | Observable result |
| --- | --- | --- |
| System context | Place a person, a focal software system and a neighbouring system. Label the arrow from the person to the focal system and the arrow from the focal system to its neighbour. | The drawing distinguishes people from systems and shows each arrow's label and direction. |
| Container diagram | Double-click the focal system. Add an application and a data store with responsibilities and technologies. Draw their connection and detail the call to the neighbouring system. | Both containers appear inside the system boundary. The internal connection shows its protocol. The external connection crosses the boundary and belongs to its context-level parent arrow. |
| Component diagram | Double-click the application. Place two components with responsibilities, name the interface through which they collaborate, and connect one component to the store. | The application owns both components. The arrow to the store crosses the application boundary and retains its link to the container-level relationship. |
| Code diagram | Double-click the component that provides the interface. Draw the interface and its operation, a class and its attribute, and the implements relationship. | The diagram identifies the class, the interface it implements and the authored signature and attribute. |
| Return and resume | Go up one level at a time, save the model, close the session and reopen the same model. | Drill down from the original context and find the authored containers, components, code and relationships at each level. |

The [C4 hierarchy scenarios](c4-hierarchy.feature) specify the actions at each level. The [architect journey](architect-journey.feature) checks that the whole design survives reopening and that supporting diagrams continue to describe the same elements after a rename. A model can be saved or published partway through this walkthrough.

## Where the examples apply

- Run shared visual-authoring rules through the hosted web editor and the desktop editor on Windows, macOS, and Linux. A step that specifies double-click, the navigator, or the lint panel exercises that user interaction.
- For drawing, layout, review, and model edits exposed to agents, exercise the same domain rules through local desktop MCP with the target diagram active. The agent features also specify the connection, follow, inspection, and error behaviours particular to that interface. A live-edit example observes the canvas between accepted edits.
- Desktop file examples use local files. Web recovery examples use an individual hosted account and a controllable disconnection. Transfer examples use independent models on the source and destination. Example filenames, geometry, and replica counts are fixture data.
- Assertions about a reopened model, exported drawing, or agent inspection are checked at those public surfaces. The implementation chooses its native file schema, visual inspection mechanism, authentication method, and exact error text.

## Coverage by product story

| Product story | Feature files |
| --- | --- |
| 1. Drill into an incomplete design | [C4 hierarchy](c4-hierarchy.feature), [architect journey](architect-journey.feature) |
| 2. Trace high-level relationships | [Structural relationships](structural-relationships.feature) |
| 3. Reuse and evolve the architecture | [Model identity](model-identity.feature), [landscapes](landscapes.feature), [dynamic diagrams](dynamic-diagrams.feature), [deployment diagrams](deployment-diagrams.feature), [architect journey](architect-journey.feature) |
| 4. Control the drawing | [Canvas layout](canvas-layout.feature), [working with larger models](working-models.feature) |
| 5. Control notation and theme | [Notation and keys](notation-and-keys.feature) |
| 6. Review and publish a drawing | [Lint and export](lint-and-export.feature), [model-file sharing](portable-models.feature) |
| 7. Remove from a diagram or delete from the model | [Removal and deletion](removal-and-deletion.feature), [structural relationships](structural-relationships.feature) |
| 8. Watch an agent design and check a system | [Agent drawing](agent-drawing.feature), [agent session](agent-session.feature) |
| 9. Retain control of the active drawing | [Agent session](agent-session.feature), [history and conflicts](history-and-conflicts.feature) |
| 10. Keep and reverse accepted changes | [History and conflicts](history-and-conflicts.feature) |
| 11. Work offline on an owned file | [Launching Archie](app-launch.feature), [desktop files](desktop-files.feature), [agent session](agent-session.feature) |
| 12. Private hosting and connectivity recovery | [Launching Archie](app-launch.feature), [hosted accounts](hosted-accounts.feature), [web recovery](web-recovery.feature) |
| 13. Transfer independent editable copies | [Portable models](portable-models.feature), [desktop files](desktop-files.feature) |

## Release exercises

| Exercise in the product spec | Examples that establish the outcome |
| --- | --- |
| Design from a blank canvas | Launch, create a model, draw through all four structural levels in the visual editor, reopen the saved model and trace down to the implementing class. On desktop, observe the agent's first visible edit and its inspection and correction of an obscured store. |
| Tell several stories about that design | Two landscape scopes, both dynamic styles, independent dynamic interactions, placements in two environments, and a shared rename. |
| Retain human control | Inactive-target rejection, automatic retry rejection, explicit resumption, model-revision conflict, agent disconnection, and ordered Undo and Redo. |
| Rearrange and retire part of the model | Selection alignment, temporary displacement, deliberate moves, component relocation, summary-arrow deletion, and restoration of a deleted hierarchy. |
| Hand the work to another author | Round trips with shared identities and diagram-specific appearance, original and imported copy independence, and SVG, PNG, and PDF exports with an outstanding lint finding. |
| Recover interrupted work | External file replacement, failed autosave and both recovery paths, pending edits after closing a disconnected tab, successful reconnection, and preserving both versions after conflict. |

The [working-model examples](working-models.feature) give repeatable observations as fixture sizes increase. The spec sets no numeric size ceiling or response-time threshold. File-compatibility examples use fixtures known to be supported or incompatible with the release under test. The detailed YAML schema and version numbers belong to the implementation.

These files are acceptance specifications. Execution against Archie requires application entry points, fixtures, and step definitions.
