---
name: c4-modelling
description: Design, draw, or review software architecture using the C4 model. Use for greenfield design from requirements, documenting an existing system, choosing the right view or abstraction, and checking a drawing for C4 meaning and visual clarity.
---

# Model software architecture with C4

Identify what the reader needs to understand or decide. For a proposed system, use requirements and make design choices explicit. A system can be designed entirely before anyone writes code. For an existing system, ground statements in the available evidence and identify uncertainty. In both cases, distinguish what exists today from a proposed change when the distinction matters.

## Offline references

- [Diagram types and review checks](references/diagram-types.md): use when choosing a view, resolving what belongs in it, or reviewing the result. Covers all four static levels and all three supporting types.
- [Modelling FAQ](references/faq.md): use when classifying a boundary or abstraction, deciding what an arrow means, or handling scale and complementary notation.

These files and the rules below are sufficient for the C4 workflow. External links in attribution are for provenance only; do not fetch the website as a modelling step.

## Choose the view by the question

| Reader's question | View | What to draw |
| --- | --- | --- |
| Who uses this system, and what does it depend on? | System context | One focal software system, the people in relevant roles, and directly interacting software systems. Describe the interactions in the reader's vocabulary. |
| What runs or stores data inside this system? | Container | Open one system boundary. Show its applications and data stores, responsibilities, technology choices, and communication. Include the people and external systems that interact with those containers. |
| How does this application divide its responsibilities? | Component | Open one container. Show cohesive units of functionality, their interfaces and collaborators. Include neighbouring containers, people, or systems where they connect directly. |
| How would this particular component work internally? | Code | Open one component. Choose the constructs that explain the design, such as types and functions, classes and interfaces, or tables and keys. Include signatures or attributes where they answer the question. |
| Which systems participate across a department or enterprise? | System landscape | Choose the organisational scope and show the people, systems, and relationships across it. Several systems can have equal prominence. |
| In what order do collaborators handle this scenario? | Dynamic | Reuse elements and interactions from the static model. For one scenario, label the specific actions and show their order with numbered interactions or a sequence diagram. |
| What runs where in production? | Deployment | Name one environment. Map instances of systems or containers onto devices, execution environments, or other deployment nodes. Nest nodes and add infrastructure such as load balancers where it explains the topology. |

Follow any coverage the user or project requires. Otherwise, context and container views are a useful foundation; add deeper or supporting views where they answer a specific question. C4 specifies neither a design sequence nor a required drawing tool. A focused view can omit unrelated elements while retaining identities and responsibilities across the model.

When the documentation describes how an algorithm works, include a supporting flowchart in the relevant section, even for a single path. Show the inputs, ordered steps, labelled branches, loops and outcomes as applicable. Put any supporting notes below it. Check that the flowchart agrees with the described behaviour before handoff.

## Establish boundaries

- Start with the capability a software system delivers and who takes responsibility for it. Ownership helps resolve ambiguous boundaries. A team, repository, or business domain alone gives insufficient evidence to classify something as a system.
- Identify applications that execute and stores that hold data. A browser application and the server API it calls are two containers even if shipped together. A schema or bucket owned by the system can be a container even when a vendor operates the infrastructure. Show replica counts and physical hosts in the deployment view.
- Within one container, group related behaviour behind meaningful interfaces. A library, folder, or package is evidence to examine. Describe the responsibility that makes the grouping a component. Use the language's own constructs when exploring how that component is implemented.
- For a microservice, establish the ownership perspective. An API and its private store might be two containers grouped within one team's larger system. An independently owned service offering a capability to other teams may deserve a system boundary of its own.
- For asynchronous messaging, identify the publisher, named queue or topic, and consumer. Show the channel as a data-store container when its identity or ownership matters. For a simple point-to-point interaction, the channel can appear on the relationship. Place physical broker instances in a deployment view where relevant.

## Draw a relationship a reader can follow

Read each arrow aloud as a sentence from source to target. For example, “Dispatch API publishes parcel status to Tracking Events” and “Notification Worker subscribes to Tracking Events” both point toward the topic. A view of message flow can instead show the topic delivering events to the worker. Pick the meaning the reader needs and make both the arrowhead and the verb express it. Label container-to-container communication with its protocol or mechanism when known. Mark an undecided technology as an open design choice.

For example, suppose a library patron should be able to reserve a book and receive a reminder. In context, draw the Patron reserving a title through the Library Reservations system, and that system requesting reminder delivery from the external Messaging Service. In a proposed container view, the Reservations Web App records holds in the Reservations Store. A Reminder Worker reads due holds from that store and requests delivery from the Messaging Service over HTTPS. The same external dependency remains identifiable at both levels. If a reader asks how two patrons are kept from claiming the last copy, focus the next drawing on the part of the Web App that allocates a hold. That question justifies the extra detail.

## Review the actual drawing

Give the view a title identifying its type and scope. Label each element with its name, kind, and responsibility. Identify technologies for containers and components as the design permits. Explain visual conventions and abbreviations in a key. Position participants so the main interaction is easy to trace. Check that labels fit, arrowheads are visible, and meaning survives loss of colour. If a crowded view tells several stories, give the reader focused views of the same model.

When using a live drawing tool such as Archie through MCP, inspect the available tools and current drawing. Take responsibility for placement, dimensions, and connections. Make coherent visible edits so a person watching can follow the design as it develops. Preserve deliberate existing arrangements when adding detail. Check the saved elements, endpoints, and geometry. When a rendered view is available, inspect it at a readable scale and correct visual problems in the drawing. A successful edit confirms that the tool accepted it. Visual inspection answers whether the reader can follow it.

Before handoff, check the full text of each new or revised C4 document and review report. In prose, captions, keys and labels, use precise names and verbs, define unfamiliar abbreviations, and remove words that do not help the reader. If the `no-ai-slop` skill is available, apply it as an additional editing pass. Preserve technical meaning, identifiers, relationships, citations and diagram syntax. Verify that any changed diagram still renders and reads correctly. For approved documents, report findings or prepare a separate proposed revision for approval.

C4 guidance adapted from Simon Brown's [C4 model for visualising software architecture](https://c4model.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The library example and live drawing guidance are original additions.
