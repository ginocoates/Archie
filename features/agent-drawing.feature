Feature: An agent authors and checks the complete drawing
  Background:
    Given a local agent is connected to Model A, the user's active desktop model
    And the user is watching the active drawing

  Rule: Each accepted drawing edit appears on the open canvas
    Scenario: Design from a brief without human layout edits
      Given the open system context diagram is empty and the agent has no source repository
      When the user gives the external agent this drawing brief
        """
        Draw a person named Person A and a proposed software system named System A.
        Place Person A to the left of System A. Show that the person uses the software system. Label that arrow "Uses the system".
        """
      Then the canvas shows a person named Person A to the left of System A
      And an arrow runs from Person A to System A with the label "Uses the system"
      And that drawing was produced through MCP without a human canvas edit

    Scenario: Show the first element while the design is still underway
      Given the context diagram is empty and there is no source repository
      When the agent places Person A at (40, 60) as its first edit
      Then the open canvas shows Person A at (40, 60) before the agent submits another edit

    Scenario: Lay out an application in a system boundary
      Given the agent has activated the container diagram for System A
      And Application C is already at (30, 40)
      When the agent places Application A inside System A at (250, 40) sized 160 by 80
      Then the canvas shows Application A at that position and size within System A
      And Application C remains at (30, 40)

    Scenario: Draw component relationships
      Given the agent has activated the component diagram for Application A containing Component A and Component D
      When the agent draws "Validates input" from Component A to Component D
      Then that labelled arrow is visible between the two components with its head at Component D

    Scenario: Design a component internally without reading code
      Given the agent has only requirements and the active code diagram for Component A contains the interface named Interface C
      When the agent places the class named Class D implementing Interface C
      Then the canvas shows Class D and its implements relationship to Interface C

    Scenario: Place a shared system on a landscape
      Given Landscape A is the active landscape and Model A already contains System A
      When the agent places the existing System A at (200, 80) in Landscape A
      Then the canvas shows System A there with its existing model identifier

    Scenario: Draw runtime behaviour
      Given View A is an active sequence diagram with System A and System B lifelines
      When the agent adds "Requests a service" from System A to System B
      Then the canvas shows that message in sequence between those lifelines

    Scenario: Draw a deployment
      Given Environment B is active with Host A and the model defines Application A
      When the agent places two Application A instances on Host A using a count
      Then the Environment B drawing shows the count of two on Host A

    Scenario: Re-route an arrow and place its label
      Given View A shows an angled arrow from System A to System C labelled "Sends a request"
      When the agent revises its path to a curve with the label above it
      Then the canvas shows the curve with "Sends a request" above it and the arrowhead at System C

    Scenario: Annotate a drawing
      Given the diagram for System B is active with Application B and Data Store B
      When the agent places the note "Data store under review" beside Data Store B
      Then the user sees that text beside Data Store B

    Scenario: Preserve group membership when arranging a drawing
      Given View A's Application B and Data Store B are enclosed by the labelled visual group Group B
      When the agent moves Group B by (20, 40)
      Then the user sees both elements translated by (20, 40) with their relative spacing preserved

    Scenario: Align multiple elements through one MCP editing call
      Given three visible containers in the active diagram have different top edges
      When the agent aligns the three top edges in one MCP editing call
      Then the canvas shows all three at the same top edge
      And Undo identifies the alignment as one edit

  Rule: The agent can inspect the actual result and correct a visual mistake
    Scenario: Detect an obscured element in a diagram with no missing labels
      Given the active drawing has no missing labels and Data Store B is completely covered by Application B
      When the agent inspects the drawing through Archie
      Then the agent identifies Data Store B as completely obscured by Application B from the inspection result

    Scenario: Verify a correction through a fresh inspection
      Given the agent's inspection identified Data Store B under Application B at (20, 20)
      And Application B is 120 units wide and the area at (240, 20) is empty
      When the agent moves Data Store B to (240, 20)
      Then the user's drawing shows Data Store B clear of Application B
      And the agent's fresh inspection identifies their separate positions and no overlap

    Scenario: Read the same diagram-scoped lint finding as the author
      Given the active diagram is View A and its lint panel identifies the unlabelled arrow from Application B to Data Store B
      When the agent requests lint findings for View A
      Then its results identify the missing label on that same arrow and only findings for View A
