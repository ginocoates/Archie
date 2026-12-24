Feature: Removing a depiction and deleting an architectural element
  Rule: Diagram removal has local scope
    Scenario: Remove a participant from one dynamic diagram
      Given View A and View B both use Application B
      And View A includes "Start" to that application and "Notify" between two other participants
      When the author removes Application B from View A
      Then View A omits the application and its "Start" interaction
      And "Notify" remains in View A
      And the model definition and the application's participation in View B remain

    Scenario: Remove a deployment placement without retiring the container
      Given Environment B shows Application B on Host A and Host B
      And the model defines Application B in System B
      When the author removes the instance on Host A from Environment B
      Then the instance on Host B remains in Environment B
      And the container diagram for System B still shows Application B

  Rule: Model-wide deletion exposes its impact before a single reversible change
    Background:
      Given Model A was authored with System B, its container Application B and that container's component Component C
      And Component C was given a code diagram showing Class C
      And the relationship from Person A to System B was detailed by an arrow from Person A to Application B
      And View A was drawn with "Start" to Application B and "Respond" between two other participants
      And Environment B was drawn with one application instance on Host A and a separate instance of System D

    Scenario: Preview deletion of an entire system
      When the architect requests model-wide deletion of System B
      Then the impact review identifies Application B, Component C and their structural diagrams within System B
      And it identifies both Person A relationships, "Start" in View A and the application instance in Environment B
      And System B and its descendants still exist pending confirmation

    Scenario: Decline deletion after seeing the impact
      Given the impact review for deleting System B is open
      When the architect cancels the deletion
      Then System B, Application B, Component C and their drawings remain
      And View A still contains "Start" and Environment B still shows Application B on Host A

    Scenario: Confirm deletion of a container and its descendants
      Given the author has reviewed the impact of deleting Application B
      When the author confirms deletion of Application B from the model
      Then Application B, Component C, their owned diagrams and the arrow from Person A to Application B are gone
      And "Start" and the application instance in Environment B are gone
      And System B, the arrow from Person A to System B, "Respond" and the System D instance remain

    Scenario: Confirm deletion of the reviewed system
      Given the architect has reviewed the full impact of deleting System B
      When the architect confirms deletion of System B from the model
      Then System B, Application B, Component C and their structural diagrams are absent
      And both Person A arrows, "Start" and the application placement on Host A are absent
      And "Respond" and the System D placement remain in their respective diagrams

    Scenario: Undo a model-wide deletion in one step
      Given the latest edit deleted System B after confirmation
      And Application B had been drawn at (40, 60) with a blue colour override on its container diagram
      When the architect chooses Undo once
      Then System B, Application B, Component C and the Class C drawing return with their original identifiers
      And Application B is again at (40, 60) with its blue override
      And the Person A arrows and their grouping, "Start" and the placement on Host A are restored

    Scenario: Agent confirms the reviewed impact from the active diagram
      Given a local agent is connected to Model A with the container diagram for System B active
      And the agent has received the deletion impact for Application B including Component C, View A and Environment B
      When the agent confirms the reviewed deletion of Application B through MCP
      Then the canvas shows System B without Application B
      And inspection of Model A shows that Component C, "Start" and the application instance on Host A were removed
      And Undo identifies that deletion as one edit
