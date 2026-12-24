# C4 modelling FAQ

Use these answers to resolve ambiguous abstractions, arrows, and choices about scope. They do not require network access.

## What am I looking at?

| Question | Working answer |
| --- | --- |
| **Is one repo a software system?** | Not by definition. Identify the capability and its responsibility boundary first. A repo can contain several applications or systems; one system can span several repos. |
| **Does a Docker container count as a C4 container?** | Not because Docker runs it. A C4 container is a logical application or data store. A Docker container, pod, VM, or execution environment is a deployment node when describing where a logical container runs. |
| **Is a database a system, container, or node?** | Name the thing precisely. An application-owned schema, bucket, or logical store is usually a C2 data-store container. The database server or managed execution environment belongs on a deployment view. An independently operated data platform that provides a capability to the focal system can appear as an external system in C1. |
| **What about browser and server code shipped together?** | If an application runs in the browser and calls a separately running server application, show two containers, regardless of packaging. Static files alone are not a browser application. |
| **Is a microservice a system or a container?** | Decide at the ownership boundary relevant to the view. An independently operated capability might be a software system with an API and private store; services inside a single team's larger system may be containers of that system. Use one consistent identity at that scope. |
| **Is a package, module, or library a component?** | It can be if it represents a distinct responsibility exposed through a meaningful interface inside one container. A folder name or import alone does not establish a component. A package dependency can remain a technology detail. |
| **How do I show queues, topics, or event buses?** | Model a named channel as a logical data-store container when its identity, ownership, or wiring matters. Otherwise describe the mechanism on the arrow. Separate the broker or managed hosting from the logical channel, and show that physical topology in deployment. |

## What does the arrow mean?

- **Dependency or data flow?** Either is useful. Choose what the view communicates, label each arrow with its own verb, and use the key if conventions differ. “Worker reads from Orders topic” points from Worker to Orders topic. “Orders topic delivers events to Worker” points the other way. Do not silently reverse an arrow because messages travel in the opposite direction to the dependency.
- **What if both ends communicate?** Show the meaningful direction and label it. When both directions matter, use separate directed and labelled relationships. An HTTP response does not usually need its own static arrow; a dynamic view may show it when the response is part of the story.
- **Can I invent a protocol or infer an interaction from proximity?** No. Use evidence of the call, data access, publish/subscribe, or design intent. Name the interaction with an unknown protocol if needed; distinguish verified behaviour from a proposal.
- **Does a parent arrow mean all children call the same target?** No. It summarizes a relationship at that scope. On drill-down, show only the child elements that actually participate and keep the direction meaningful at the child level.

## How much should I draw?

- **Must I draw all levels?** General C4 does not require every level. Follow the user's or project's coverage requirements first. Otherwise, C1 and C2 are a starting point; add C3, C4, or supporting views where the reader needs more. These are zoom levels, not project phases or separate team assignments.
- **What if there are hundreds of things at the same level?** Keep one model, then create smaller views by feature, responsibility, dependency, or audience. Do not copy identities or add an unofficial zoom level merely to reduce clutter. Update the model or relevant views as part of changes that affect them.
- **Can I use different names, icons, or diagramming tools?** Yes. C4 does not mandate shapes, colours, or tooling. Keep the meaning of the levels explicit. If local terminology differs, define it in the key or text so readers can map it. Prefer precise concepts to adding levels to absorb ambiguous words.
- **Does this replace UML, arc42, flowcharts, or data modelling?** No. Use them alongside C4 where they fit. In arc42, C1 can serve Context and Scope, and C2, C3, and C4 can serve progressively deeper Building Block views. Use an ERD for detailed data structure, a state diagram for lifecycle states, and a flowchart for algorithm steps and decisions.
- **Can I document an SDK or library by itself?** C4 is geared toward software systems. A C4 model of an application using the library can explain how it fits. For the library's internal API or types alone, a code-level view or UML may be more direct.

Sources for attribution, not runtime dependencies: Simon Brown's [C4 FAQ](https://c4model.com/faq), [abstraction FAQ](https://c4model.com/abstractions/faq), [diagram FAQ](https://c4model.com/diagrams/faq), [microservices](https://c4model.com/abstractions/microservices) and [queues and topics](https://c4model.com/abstractions/queues-and-topics), paraphrased and supplemented under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
