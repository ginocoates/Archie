Feature: Authoring the layout of a diagram
  Rule: Geometry belongs to the depiction being edited
    Scenario: Move one depiction of a shared system
      Given System B is at (80, 80) in Landscape A and at (200, 100) in Landscape B
      When the architect places System B at (320, 120) in Landscape A
      Then Landscape A shows System B at (320, 120)
      And Landscape B still shows System B at (200, 100)

    Scenario: Resize a container in its drawing
      Given Application B is 100 units wide and 60 high in the container diagram for System B
      When the architect resizes its depiction to 180 by 90
      Then Application B occupies 180 by 90 units in that diagram

    Scenario: Add detail without disturbing an authored arrangement
      Given Application B is at (30, 60) and Data Store B at (300, 60)
      When the architect places Component D at (160, 180)
      Then Component D appears at (160, 180)
      And the application and store remain at (30, 60) and (300, 60) respectively

    Scenario: Pan to another part of a drawing
      Given Person A is visible at the left of a landscape and System C is beyond the right edge of the viewport
      When the architect pans until System C is in view
      Then System C is visible and the distance between Person A and System C in diagram units is unchanged

    Scenario: Zoom in to read a label
      Given the canvas displays a relationship labelled "Stores a record"
      When the architect increases the canvas magnification
      Then the label is displayed larger
      And the endpoints keep their positions in diagram units

    Scenario Outline: Choose the route of an arrow on the drawing
      Given an arrow from Application C to Application B labelled "Sends a request"
      When the architect sets the arrow path to <route>
      Then the drawing shows a <route> path from Application C to Application B
      And the arrowhead is at Application B with the label "Sends a request"

      Examples:
        | route    |
        | straight |
        | angled   |
        | curved   |

    Scenario: Move a relationship label clear of another box
      Given the label "Sends a request" on the Application C to Application B arrow overlaps Data Store B
      When the architect moves the label into the empty space above that arrow
      Then "Sends a request" is visible above the arrow without overlapping Data Store B
      And the arrow still connects Application C to Application B

  Rule: Multi-selection changes a layout in one action
    Scenario: Translate several elements by the same offset
      Given A is at (10, 20), B at (50, 40) and C at (180, 80)
      When the architect moves the selection of A and B by (20, 10)
      Then A is at (30, 30), B at (70, 50) and C at (180, 80)
      And the latest Undo describes the selection move

    Scenario: Align selected containers
      Given Application C, Application B and Data Store B have different left edges
      When the architect aligns their left edges as a selection
      Then all three left edges share the same horizontal position

    Scenario: Distribute selected containers evenly
      Given three equal-width containers in one row have gaps of 20 and 100 units
      When the architect distributes the three horizontally
      Then the two horizontal gaps are equal
      And the containers remain in their original left-to-right order

    Scenario: Undo a multi-element alignment together
      Given the last canvas action aligned A, B and C whose left edges had been 10, 20 and 30
      When the architect chooses Undo
      Then the left edges of A, B and C are again 10, 20 and 30 respectively

  Rule: Notes and visual groups are diagram content
    Scenario: Group elements visually without changing their architectural owner
      Given Application B and Data Store B belong to System B and are visible in its container diagram
      When the architect groups them under the label "Group A"
      Then the diagram shows the labelled group enclosing Application B and Data Store B
      And the navigator still lists both containers under System B

    Scenario: Add an explanatory note
      Given the diagram for System B shows the arrow from Application C to System C
      When the architect places the note "External interface under review" beside that arrow
      Then the text appears beside the arrow in the diagram for System B

    Scenario: Move a labelled visual group as one unit
      Given the labelled group "Group A" encloses Application B at (20, 30) and Data Store B at (90, 30) inside System B
      When the architect moves Group A by (40, 20)
      Then Application B is at (60, 50) and Data Store B at (130, 50) inside the moved group
      And their owning software system is still System B

    Scenario: Ungroup without losing members or connections
      Given Group A groups Application B at (20, 30) and Data Store B at (90, 30) with a "Writes" arrow between them
      When the architect ungroups Group A
      Then the labelled group is gone
      And both containers keep their positions, ownership and "Writes" connection
