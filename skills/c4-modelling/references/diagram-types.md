# C4 diagram types

Use the table in `SKILL.md` to select a view. Use this reference to decide what belongs inside its boundary, which neighbours to show, and what to leave for another view. Build each view from the same named model elements, not new copies with similar names.

## Core static views

| View | Inside the scope | Supporting context | Keep out |
| --- | --- | --- | --- |
| **C1 System context** | One focal software system, described by the capability it provides. | The people in relevant roles and the other systems that directly interact with it. | Internal apps and stores, protocols, individual machines, and distant dependencies. |
| **C2 Container** | One system's main applications and data stores. Show what each runs or stores, its technology if known, and how it communicates. | People and software systems that interact with these containers directly. | Internal modules, replica counts, network topology, and hosts. |
| **C3 Component** | One container's cohesive parts, such as a request handler, order service, and storage adapter. Label the responsibility or interface that makes each part meaningful. | Sibling containers, people, and external systems when a component directly interacts with them. | Treating collaborators as internal components; listing files or packages without a design reason. |
| **C4 Code** | One component's code design. Show the constructs that answer the question: classes and interfaces, modules and functions, types, or tables and keys. | Only code-level collaborators needed to explain the design. | An exhaustive file listing. Prefer generated or focused views for details that change often. |

When drilling in, keep the owner and directly relevant neighbours recognizable. Re-express relationships at the child level with the actual source and target. For example, if the Orders system calls Payments, C2 might show its Orders API calling Payments, and C3 might show its Payment Gateway adapter doing so. Do not imply every child contacts Payments or connect two parts whose interaction is only assumed. Keep the relevant cross-boundary participant outside the focal boundary.

## Supporting views

- **System landscape:** Choose a named organisational scope, such as Customer Operations. Show people and systems across it, with no requirement to put one system at the centre. Use C1 when the question instead starts with one focal system. A landscape is not a deeper zoom level.
- **Dynamic:** Choose a single runtime story, such as “Reserve an available book.” Reuse the systems, containers, or components from the static model at the level that explains the story. Label specific actions and number them, or use a sequence diagram with lifelines. Add a meaningful failure path only if it helps answer the question; do not substitute the sequence for an algorithm flowchart.
- **Deployment:** Choose one environment (for example, production) and one or more systems. Place instances of software systems or containers on devices, cloud services, clusters, or other deployment nodes. Nest nodes when it explains where software runs. Include relevant infrastructure, such as load balancers and DNS. Show multiple instances or counts here, not as separate logical containers. Components normally run inside their container; do not promote them to independently deployed units without evidence.

## Check the view before handoff

1. **Scope:** The title names the view type and its scope. The boundary has one meaning. Reference elements stay outside it unless they are genuinely owned parts.
2. **Identity:** Each element has a stable name, type, and useful responsibility. Technologies belong on containers and components where known; use a key to explain conventions and abbreviations.
3. **Relationships:** Read each directed arrow as “source does something to target.” Use a specific verb; add a known protocol or mechanism to a container interaction. Split a reciprocal interaction only when both directions carry relevant meaning.
4. **Readability:** Follow the main story at viewing size. Fix crossed or obscured arrows and clipped labels. Do not use colour as the only way to convey meaning. Split distinct stories into focused views of the same model if necessary.
5. **Evidence:** Label observed and proposed architecture distinctly. Mark an unknown as unknown instead of guessing a technology, dependency, or hosting detail.

Sources for attribution, not runtime dependencies: Simon Brown's [C4 diagram types](https://c4model.com/diagrams), [notation](https://c4model.com/diagrams/notation), and [review checklist](https://c4model.com/diagrams/checklist), paraphrased and supplemented under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
