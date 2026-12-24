Feature: Preserving a visually authored architecture across editing sessions
  Use the visual editor to build these diagrams. On desktop the architect can
  work offline and save to a local file. On web the architect uses a private library.

  Rule: A saved model retains its design at every level of detail
    Scenario: Reopen a saved model and trace its hierarchy from system context to code
      Given the architect launched Archie and created a model with an empty system context
      And drew a person using the focal software system and a labelled arrow from that system to a neighbouring system
      And double-clicked the focal system and drew an application connected to a data store by "Writes data" using a chosen protocol
      And double-clicked the application and connected two components through a named interface
      And double-clicked the target component and drew a class implementing that interface with the operation "apply(value): Result"
      And saved the model and closed the editing session
      When the architect reopens that model from their saved models
      Then the context shows the same person, both systems and both directed relationships with their authored labels
      And drilling into the focal system shows the application pointing to the store with "Writes data" and the chosen protocol
      And drilling into the application shows the two original components connected through the named interface
      And drilling into the target component shows the class implementing that interface with the saved operation signature

  Rule: Supporting diagrams reference the same architectural elements
    Scenario: Propagate a container rename across structural, dynamic and deployment diagrams
      Given a system appears on two landscapes and owns a container named "Container A"
      And a numbered dynamic diagram shows that container in orange sending "Start" then "Finish" to a neighbouring system
      And a sequence diagram shows "Check input" from the same container to that system
      And one environment shows one instance of the container on Host A and another shows four on Host B
      When the architect renames the container to "Container B" in its structural diagram
      Then the same system shown on both landscapes still owns the container, now displayed as "Container B"
      And the orange participant is labelled "Container B" with "Start" first and "Finish" second
      And the "Check input" message originates from the lifeline labelled "Container B"
      And both deployments display "Container B" with one instance on Host A and four on Host B
