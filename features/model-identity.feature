Feature: Shared architectural facts across independent drawings
  Rule: Placing an existing element preserves its identity
    Scenario: Create a new system with a chosen identifier
      Given Model A contains a software system named System A with identifier "system-a"
      When the architect creates System D as a new system with identifier "system-d"
      Then both identifiers are available as distinct systems to place on another diagram

    Scenario: Reuse an author-chosen element identifier
      Given the container diagram for System B contains Application B with identifier "container-b"
      When the architect places that existing application in the View A dynamic diagram
      Then View A refers to the element "container-b"
      And the model still contains one definition of Application B

    Scenario: Choose a readable identifier for a relationship
      Given the container diagram shows Application C and Application A
      When the architect connects them with "Sends input" and chooses identifier "relationship-a"
      Then the model identifies "relationship-a" as the relationship from Application C to Application A

    Scenario: Rename a shared element across structural, dynamic and deployment drawings
      Given "container-b" appears in the container diagram for System B and a dynamic interaction
      And Environment B shows three deployed instances of "container-b"
      When the architect renames "container-b" to Renamed Application B
      Then the container, interaction participant and three deployed instances all display Renamed Application B
      And all still refer to "container-b"

    Scenario: Preserve each diagram's layout while revising a shared fact
      Given Application B is orange at (80, 40) in View A and blue at (320, 100) in View B
      When the architect changes its responsibility to "Handles requests and responses"
      Then both diagrams describe the new responsibility
      And View A still shows the orange application at (80, 40)
      And View B still shows the blue application at (320, 100)

    Scenario: Update a technology shared by two depictions
      Given Application A appears in its container diagram and View A using Technology C
      When the architect changes the container's technology to Technology A
      Then the Application A definition inspected from either drawing shows Technology A

    Scenario: Change the endpoint of a shared architectural relationship
      Given the model relationship "relationship-c" is shown from Person A to System A in two landscapes
      And the model also defines System D
      When the architect changes the target of "relationship-c" to System D
      Then both landscapes show "relationship-c" from Person A to System D

  Rule: A component can change container while retaining its design
    Scenario: Move a component used by another diagram
      Given Component C in Application C has identifier "component-c" and a code diagram containing Class C
      And View A uses "component-c" as a participant
      And the component has an architectural relationship "Calls collaborator" to Component D
      When the architect moves Component C to Application D
      Then Application D owns "component-c" and Application C no longer owns it
      And drilling into Component C still reveals Class C
      And View A still refers to the same component
      And "Calls collaborator" still connects Component C to Component D

    Scenario: Identify affected relationship detail after a move
      Given the Application C to Data Store B relationship is detailed by Component C writing to Data Store B
      When the architect moves Component C from Application C to Application D
      Then Archie identifies the detailed relationship to Data Store B for review
      And the endpoints remain Component C and Data Store B

    Scenario: Undo a component relocation with its detail intact
      Given the latest edit moved Component C from Application C to Application D
      And Component C has a code diagram with Class C and a "Calls collaborator" relationship to Component D
      When the architect chooses Undo
      Then Application C owns the same Component C again and Application D no longer owns it
      And Component C still owns the Class C drawing and its "Calls collaborator" relationship points to Component D
