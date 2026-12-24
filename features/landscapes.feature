Feature: Named landscapes of a shared architecture
  Rule: The author chooses the scope, participants and layout of each landscape
    Scenario: Create the first landscape from the existing context
      Given Model A's context shows Person A, System A and System B and the model has no landscapes
      When the architect creates the landscape "Landscape A" for Scope A and places those three existing participants on it
      Then Landscape A is available in the navigator with that scope and the three shared participants
      And Model A's context still shows the same person and systems

    Scenario: Create a second landscape with a narrower scope
      Given Model A has a landscape named Landscape A containing Person A, System A, System B and System D
      When the architect creates the landscape "Landscape B" showing Person A and System B
      Then the navigator lists both landscapes
      And Landscape B shows Person A and System B while Landscape A still includes System D

    Scenario: Connect systems on a landscape
      Given Landscape A includes System A and System B
      When the architect draws "Requests a service" from System A to System B
      Then Landscape A shows the labelled arrow pointing at System B

    Scenario: Reopen a renamed landscape with its authored layout
      Given the landscape "Original Landscape" was renamed "Landscape A" and saved with System B at (240, 80)
      When the architect opens Landscape A from the navigator
      Then Landscape A shows System B at (240, 80)
      And the navigator has no second landscape called Original Landscape

    Scenario: Rename the landscape while retaining its participants
      Given Original Landscape is a landscape of Model A containing System A and System B
      When the architect renames Original Landscape to Landscape A
      Then the navigator lists Landscape A in place of Original Landscape with the same two systems

    Scenario: Remove a landscape without retiring its systems
      Given Landscape A and Landscape B both show System B
      When the architect deletes the Landscape B diagram
      Then Landscape B is absent from the navigator
      And Landscape A still shows the same software system, System B

    Scenario: Undo deletion of a landscape with an authored layout
      Given the last edit deleted Landscape B which showed System B at (240, 80)
      When the architect chooses Undo
      Then Landscape B returns to the navigator with the same System B at (240, 80)
