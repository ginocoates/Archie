Feature: Exploring a model through the C4 hierarchy
  Rule: A system context diagram is an editable starting point
    Scenario: Start a proposed system without source code
      Given the architect has launched Archie and has only requirements for a proposed software system
      When the architect creates the model named "Model A"
      Then an empty system context diagram opens for editing

    Scenario: Describe a person and their interaction with the focal system
      Given the context diagram contains Person A with responsibility "Submits requests"
      And it contains System A with responsibility "Handles requests"
      When the architect draws "Uses the system" from Person A to System A
      Then the diagram shows the arrowhead at System A and the label "Uses the system"
      And the person and software system are identifiable by name, kind and responsibility

    Scenario: Place the proposed focal system on a blank context diagram
      Given a newly created model has an empty context canvas
      When the architect places a software system, names it and gives it the responsibility "Handles requests"
      Then the context identifies the focal software system by its chosen name and shows "Handles requests" as its responsibility

    Scenario: Place a person on the context diagram
      Given the context diagram contains a focal software system
      When the architect places a person to the left of that system and assigns the role "Submits requests"
      Then the drawing shows the person to the left of the focal system with the assigned role

    Scenario: Add a neighbouring software system
      Given the context diagram shows a person using the focal software system
      When the architect places a neighbouring software system to its right with responsibility "Provides a service"
      Then both systems are identifiable and the neighbour on the right shows "Provides a service"

    Scenario: Connect the focal system to a neighbouring system
      Given "Uses the system" points from Person A to System A and System B is visible to its right
      When the architect draws "Requests a service" from System A to System B
      Then the context shows "Requests a service" pointing at System B and "Uses the system" pointing from Person A to System A

    Scenario: Drill into the focal system for the first time
      Given a context diagram contains a person, a neighbouring system and a focal system with no containers
      When the architect double-clicks the focal system
      Then its empty container diagram is active inside its labelled system boundary
      And the person and neighbouring system remain visible outside that boundary

    Scenario: Drill into a neighbouring system in the same context
      Given System A is the focal system and System B is a neighbouring system
      And Person A is visible in their context diagram
      When the architect double-clicks System B
      Then the container diagram for System B is active inside its labelled boundary
      And Person A and System A remain visible in the surrounding context

    Scenario: Draw the first container in an empty system
      Given the architect has expanded a software system that has no containers
      When the architect places an application inside its boundary
      Then the application appears in the system’s container diagram
      And the navigator identifies that system as its owner

  Rule: Each structural owner has a single drill-down destination
    Scenario: Describe an application inside its system boundary
      Given the architect has expanded a system with no containers
      When the architect adds an application with technology "Technology A" and responsibility "Handles requests"
      Then the new container appears inside the system boundary as an application with that technology and responsibility

    Scenario: Add a data store alongside an application
      Given System A's container diagram shows Application A
      When the architect places Data Store A beside it as a data store using Technology B with responsibility "Writes data"
      Then the diagram shows the application and the data store inside System A and identifies the store's technology and responsibility

    Scenario: Label a directed relationship between containers
      Given Application A and Data Store A are inside System A's container boundary
      When the architect draws "Writes data" from Application A to Data Store A using Protocol A
      Then "Writes data" points from the application to the data store and identifies Protocol A

    Scenario: Detail a cross-boundary relationship on the container diagram
      Given System A is expanded with Application A inside it and System B outside it
      And the architect has selected the context arrow "Requests a service" from System A to System B
      When the architect draws its child "Calls the service" from Application A to System B using Protocol B
      Then the container diagram shows "Calls the service" pointing across System A's boundary to System B with Protocol B
      And that arrow is grouped under "Requests a service"

    Scenario: Drill into a container with no components
      Given System A contains Application A and Data Store A and Application A has no components
      When the architect double-clicks Application A
      Then the empty component diagram is active inside the Application A boundary
      And Data Store A is visible outside that boundary

    Scenario: Place the first component inside its container
      Given the architect has opened the empty component diagram of a container
      When the architect places a component with responsibility "Receives requests"
      Then the diagram shows the new component inside its owning container with that responsibility

    Scenario: Add a second component and describe its responsibility
      Given Component A is inside Application A
      When the architect draws Component B beside Component A with responsibility "Stores data"
      Then Application A owns both components and the drawing shows Component B's responsibility

    Scenario: Connect components through a named interface
      Given the component diagram for Application A shows Component A and Component B
      When the architect draws "Passes data" from Component A to Component B through Interface A
      Then the component diagram shows Component A calling Component B with the label "Passes data" and identifies Interface A

    Scenario: Connect a component to a container outside its boundary
      Given the parent arrow "Writes data" connects Application A to Data Store A
      And Application A is expanded with Component B inside it
      When the architect details that arrow with "Writes a record" from Component B to Data Store A using Protocol A
      Then the component diagram shows the labelled Protocol A arrow from the component to the store outside its container
      And "Writes a record" is a child of "Writes data"

    Scenario: Drill into a component with no code elements
      Given the active component diagram contains a component with no code elements
      When the architect double-clicks that component
      Then its empty code diagram is active for editing and the navigator lists one code diagram for that component

    Scenario: Draw an interface with an operation signature
      Given the architect has opened an empty code diagram without a source repository
      When the architect draws an interface with operation "apply(value): Result"
      Then the component's code diagram identifies the interface and shows that operation signature

    Scenario: Draw a class with an attribute
      Given the code diagram contains an interface
      When the architect draws a class with the attribute "name: String"
      Then the diagram shows the class with its attribute alongside the existing interface

    Scenario: Connect the implementing class to its interface
      Given a component’s code diagram contains one class and one interface
      When the architect draws an implements relationship from the class to the interface
      Then the diagram identifies the class as the implementer and the interface as the target of the relationship

    Scenario: Reopen a system's existing container diagram
      Given System B has a container diagram showing Application B and Data Store B
      And System B is collapsed in the context diagram
      When the architect double-clicks System B
      Then the existing diagram opens with Application B and Data Store B in their authored positions
      And the navigator lists one container diagram for System B

    Scenario: Describe communication between an application and its store
      Given the diagram for System B contains Application B and Data Store B
      And Data Store B is a data store using Technology B with responsibility "Stores records"
      When the architect draws "Stores a record" from Application B to Data Store B using Protocol A
      Then the arrow points at Data Store B and identifies "Stores a record" and Protocol A
      And the drawing identifies the store's technology and responsibility

    Scenario: Inspect components inside one container
      Given Application B owns Component C and Component D
      And Component C calls Component D through Interface B
      When the architect double-clicks Application B in its container diagram
      Then its single component diagram shows Component C, Component D and their interface relationship
      And the surrounding System B boundary remains visible

    Scenario: Double-click a component to reach its single code diagram
      Given Component A in Application A owns the code diagram containing Class D
      When the architect double-clicks Component A in the component diagram
      Then the active drawing shows Class D inside Component A
      And the navigator lists one code diagram for Component A

    Scenario: Design an interface before implementing a component
      Given Component C has an open code diagram and no source repository
      And the diagram contains the class named Class B and the interface named Interface B with operation "apply(value): Result"
      When the architect draws an implements relationship from Class B to Interface B
      Then the single code diagram for Component C shows the class implementing the interface
      And the operation signature is visible on Interface B

    Scenario: Use a relational design for a component
      Given the active code diagram for Component E contains the tables TableA and TableB
      And TableA has primary key id and TableB has attribute parent_id
      When the architect relates TableB.parent_id to TableA.id
      Then the diagram identifies the two tables, keys and the relationship between them

    Scenario: Use functions and types for a component
      Given the active code diagram for Component F contains the type Result
      When the architect adds the function "transform(value): Result"
      Then Component F's code diagram shows the function signature and the type Result

    Scenario: Go up exactly one level
      Given the active diagram is the code diagram for Component C inside Application B
      When the architect goes up one level
      Then the active diagram is the component diagram of Application B containing Component C

    Scenario: Go up from components to containers
      Given Application A's component diagram is active inside System A alongside its sibling Data Store A
      When the architect goes up one level
      Then System A's container diagram is active with Application A and Data Store A visible

    Scenario: Go up from containers to system context
      Given System A's container diagram is active in Model A's context with Person A and System B
      When the architect goes up one level
      Then Model A's system context diagram is active with Person A, System A and System B visible

    Scenario: Return directly to authored code from the navigator
      Given the active drawing is Model A's system context and Class A implements Interface A inside Component B
      When the architect opens Component B's code diagram in the navigator
      Then that model's code diagram is active with the same class, interface and implements relationship

    Scenario: Reach a supporting diagram directly through the navigator
      Given Component C's code diagram is active in Model A
      And Model A has a deployment diagram for Environment B
      When the architect opens Environment B in the navigator
      Then Environment B's deployment diagram is active in the same model

  Rule: Collapsing distinguishes temporary displacement from an authored move
    Scenario: Restore an element displaced by expansion
      Given expanding System B temporarily moved Person A from (80, 80) to (40, 80)
      When the architect collapses System B
      Then Person A is at (80, 80) in the context diagram

    Scenario: Preserve a deliberate move made while expanded
      Given expansion temporarily displaced Person A from (80, 80)
      And the architect subsequently placed Person A at (200, 140) on the expanded drawing
      When the architect collapses System B
      Then Person A is at (200, 140) in the context diagram
