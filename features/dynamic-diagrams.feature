Feature: Ordered interactions in a dynamic diagram
  Rule: Each named dynamic diagram keeps its chosen drawing style
    Scenario: Create a dynamic diagram with numbered arrows
      Given Model A contains the systems System A and System B
      When the architect creates "View A" as a numbered-arrow diagram with System A at (60, 80) and System B at (280, 140)
      Then View A shows System A at (60, 80) and System B at (280, 140)

    Scenario: The style of an existing dynamic diagram is fixed
      Given View A was created as a numbered-arrow diagram with "Request" as step 1
      When the architect inspects the available edits for View A
      Then its style is numbered arrows with no action for converting it to a sequence diagram
      And "Request" retains its numbered arrow

    Scenario: Create a second dynamic diagram with lifelines
      Given Model A already has a numbered-arrow diagram named View A
      When the architect creates "View C" in sequence style with System A and System B
      Then View C shows a lifeline for each participant
      And View A remains a distinct numbered-arrow drawing

    Scenario: Reopen a saved diagram in its original style
      Given View C was saved as a sequence diagram with a request from System A to System B
      When the architect reopens View C
      Then the request connects the System A and System B lifelines in sequence style

  Rule: Ordered steps belong to their dynamic diagram independently of structural arrows
    Scenario: Draw the first sequence message between shared participants
      Given the new View C sequence diagram shows System A and System B as lifelines with no messages
      When the architect draws "Requests a service" from System A to System B
      Then the first message on the sequence runs from the System A lifeline to the System B lifeline with that label

    Scenario: Create an interaction absent from the container diagram
      Given Application B and System C appear in View A
      And no structural arrow connects them
      When the architect draws "Initiate operation" from Application B to System C
      Then View A shows "Initiate operation" as its first step
      And there is still no structural arrow between Application B and System C

    Scenario: Use the same two participants twice
      Given step 1 of View A is "Initiate operation" from Application B to System C
      When the architect appends "Complete operation" from Application B to System C
      Then View A numbers "Initiate operation" first and "Complete operation" second

    Scenario: Reorder a numbered interaction without moving its participants
      Given the numbered View A diagram shows "Finish" first and "Start" second
      And Application B is at (40, 80) and System C at (300, 80)
      When the architect moves "Start" ahead of "Finish" in interaction order
      Then "Start" is numbered 1 and "Finish" is numbered 2
      And both participants remain at their authored positions

    Scenario: Reorder a sequence by its message order
      Given the View A sequence shows "Finish" above "Start" between the same two lifelines
      When the architect moves "Start" before "Finish"
      Then the "Start" message appears above "Finish"

    Scenario: Edit a dynamic message independently of a static arrow
      Given the container diagram labels an arrow from Application B to System C "Handles requests"
      And View A has a message between those participants named "Start"
      When the architect relabels the message "Start operation"
      Then View A shows "Start operation"
      And the container arrow still reads "Handles requests"

    Scenario: Remove one of several messages between the same participants
      Given View A shows "Start", "Finish" and "Notify" in that order
      When the architect removes the "Finish" step
      Then View A shows "Start" followed by "Notify"
      And the participants in "Finish" remain in the model

    Scenario: Introduce a new system as an interaction participant
      Given the model has no System E and View A contains Application B
      And Landscape A shows only System A and System B
      When the architect introduces System E as the target of "Checks input" from Application B in View A
      Then View A displays that interaction to System E
      And System E is available as an existing system when authoring another diagram
      And Landscape A still shows only System A and System B

  Rule: The author controls the lifecycle of the drawing independently of its participants
    Scenario: Rename a dynamic diagram
      Given Model A contains a sequence diagram named View A with the step "Finish"
      When the architect renames View A to "Renamed View A"
      Then the navigator shows Renamed View A in place of View A
      And Renamed View A still contains the "Finish" message in sequence style

    Scenario: Delete a dynamic diagram
      Given View A owns the "Finish" step and refers to Application B also used in View B
      When the architect deletes View A
      Then View A and its "Finish" step are absent
      And View B still refers to the same Application B

    Scenario: Undo deletion of a dynamic diagram
      Given the last edit deleted View A with Application B at (40, 80) and step 1 "Finish" to System C
      When the architect chooses Undo
      Then View A is restored with Application B at (40, 80)
      And step 1 again shows "Finish" from Application B to System C
