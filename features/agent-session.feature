Feature: Controlling a live local agent session
  Rule: A connected agent works within the user's active desktop model
    Scenario: Connect the agent to the architect's chosen open model
      Given the architect has opened Model A in desktop Archie and left Model B unopened in the library
      When the architect connects a local agent to work on Model A
      Then the agent's inspection identifies Model A and the same active drawing the architect sees

    Scenario: Start a model from requirements alone
      Given desktop Archie is running offline without an account or open model
      And a local agent is connected and has only requirements for a proposed system
      When the agent creates the model named Model A through MCP
      Then Model A's blank system context diagram opens on the user's canvas
      And the agent's inspection identifies Model A as the active model

    Scenario: First save of the agent-created model uses the user's file choice
      Given the agent created Model A and placed System A before the model had a file
      When the user first saves Model A to a chosen project path
      Then the file at that path opens with System A in its system context diagram

    Scenario: A hosted account does not grant an agent an editing session
      Given Alex owns a hosted model named Model A and has no local desktop session
      When an external agent requests MCP access to that hosted model
      Then the web service grants no MCP editing session for Model A

    Scenario: Inspect an inactive diagram of the current model
      Given the user has opened Model A on desktop with View A active
      And the container diagram for System B in Model A defines "container-b"
      When the connected agent inspects Model A to locate "container-b"
      Then it receives the Application B definition and its owner System B
      And View A remains the active drawing

    Scenario: Deny access to an unopened library model
      Given Model A is active and Model B is an unopened model in the desktop library
      When the connected agent asks to inspect Model B through MCP
      Then it receives no content from Model B
      And Model A remains active

    Scenario: Refuse an edit outside the active model
      Given Model A is active and unopened Model B contains System F
      When the agent submits an edit renaming System F in Model B
      Then MCP rejects the edit
      And Model B retains System F and Model A remains unchanged

    Scenario: Follow the agent into its next existing diagram
      Given the user is following an agent on the context diagram of Model A
      And Model A contains the deployment diagram Environment B
      When the agent activates Environment B
      Then the user's canvas shows Environment B as the active diagram for editing

    Scenario: Create the next drawing in the active model
      Given the user is following an agent in Model A and there is no View B diagram
      When the agent creates View B as the next active sequence diagram
      Then the user sees the View B drawing open
      And the navigator lists View B in Model A

  Rule: User navigation takes priority over pending edits
    Background:
      Given View A and Environment B are diagrams in the active desktop model, Model A
      And an agent read View A with Application B at (10, 20)
      And the user has since navigated to Environment B

    Scenario: Reject an edit aimed at the drawing the user left
      When the agent submits its pending View A move to (100, 200)
      Then MCP reports that the target diagram is inactive
      And View A still has the application at (10, 20)
      And Environment B is unchanged and active
      And no Undo entry is added

    Scenario: An automatic retry cannot take back the canvas
      Given the pending move to (100, 200) was rejected for targeting inactive View A
      When the agent automatically retries that move
      Then the edit is rejected again
      And Environment B stays active and View A retains (10, 20)

    Scenario: Returning to the drawing does not replay a rejected edit
      Given a View A move to (100, 200) was rejected while Environment B was active
      When the user returns to View A
      Then View A still shows Application B at (10, 20)
      And Undo contains no entry for the rejected move

    Scenario: Resume with a newly submitted edit
      Given the user has since returned to View A and the agent has read its current model revision
      When the agent submits a new move of Application B to (100, 200) targeting active View A
      Then View A displays Application B at (100, 200)
      And Undo includes one accepted move

    Scenario: Resume in the old diagram on explicit user instruction
      Given the user has explicitly asked the agent to resume work in View A
      When the agent makes View A active in response to that instruction
      Then the user's canvas shows View A
      And the application is still at (10, 20) pending a new edit

  Rule: The user can end access and retain the work
    Scenario: Disconnect one agent while keeping the model open
      Given the agent has just added System B to Model A and is still connected
      When the user disconnects the agent
      Then Model A remains open with System B visible
      And Undo still identifies the addition of System B

    Scenario: Refuse a disconnected agent's next edit
      Given an agent is disconnected and Model A remains open with a system named System B
      When that agent attempts to rename System B
      Then its edit is refused and the name is still System B

    Scenario: Continue human editing after disconnection
      Given the agent is disconnected and Model A's context diagram remains open
      When the architect adds Person A on the canvas
      Then Person A is present alongside the saved content in Model A

    Scenario: Quitting desktop Archie ends the local connection
      Given an agent has a local MCP connection to the running desktop app
      When the user quits desktop Archie
      Then the agent's local connection ends

  Rule: The architect can stop following the agent
    Scenario: Take over navigation while an agent is drawing
      Given the architect is following an agent drawing View A in Model A and the model contains Environment B
      When the architect leaves follow mode to navigate independently to Environment B
      Then Environment B is active on the architect's canvas and agent editing of View A is paused
