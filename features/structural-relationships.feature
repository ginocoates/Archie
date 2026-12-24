Feature: Tracing a summary arrow to its detailed connections
  Rule: A structural relationship can own explicitly grouped detailed arrows
    Scenario: Expand a system to see the authored detail of a parent arrow
      Given "Uses the system" connects Person A to System A
      And its child "Sends input" connects Person A to Application C inside System A
      When the architect expands System A
      Then "Uses the system" is subdued and remains selectable
      And "Sends input" is visible from Person A to Application C

    Scenario: Assign two distinct connections to the same parent
      Given "Uses the system" is selected on the expanded System A boundary
      And its existing child "Reads data" points to Application C
      When the architect adds "Sends a request" to Application A as another child of "Uses the system"
      Then both child arrows belong to "Uses the system"
      And their targets remain Application C and Application A respectively

    Scenario: Trace a child relationship one level deeper
      Given "Sends a request" connects Person A to Application A and belongs to "Uses the system"
      And the expanded Application A contains Component A
      When the architect adds "Handles input" from Person A to Component A under "Sends a request"
      Then "Handles input" has parent "Sends a request"
      And "Sends a request" still has parent "Uses the system"

    Scenario: Collapse preserves the summary
      Given System A is expanded with "Uses the system" and its detailed arrow "Sends a request"
      When the architect collapses System A
      Then the context diagram shows "Uses the system" pointing to System A
      And its internal "Sends a request" arrow is hidden

    Scenario: Reopen the boundary after saving it collapsed
      Given the saved model has System A collapsed and "Uses the system" grouping "Sends a request" to Application A
      When the architect expands System A in the reopened model
      Then "Sends a request" points to Application A under "Uses the system"

  Rule: Deleting a summary alone preserves relationships whose endpoints survive
    Scenario: Keep the detailed connection without its former parent
      Given "Uses the system" has child "Sends a request" connecting Person A to Application A
      And "Sends a request" has child "Handles input"
      When the architect confirms deletion of only "Uses the system"
      Then the model has no "Uses the system" arrow
      And "Sends a request" still connects Person A to Application A without a parent
      And "Handles input" still belongs to "Sends a request"

    Scenario: Undo restores the parent and its original grouping
      Given the latest edit deleted only "Uses the system" which grouped "Reads data" and "Sends a request"
      When the architect chooses Undo
      Then "Uses the system" is restored with both original child arrows
