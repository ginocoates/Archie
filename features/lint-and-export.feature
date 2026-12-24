Feature: Reviewing and publishing a diagram
  Rule: Lint identifies the item and the problem in the active diagram
    Scenario: Report an unlabelled relationship only in its own diagram
      Given View A has an unlabelled arrow from Application C to Application B
      And View B has a different unlabelled arrow from Application D to Data Store B
      When the author opens the lint panel for View A
      Then the findings identify the Application C to Application B arrow as missing a label
      And they omit the Application D to Data Store B arrow in View B

    Scenario Outline: Identify missing diagram notation
      Given the System B drawing has an empty <detail>
      When the author reviews lint findings for System B
      Then a finding identifies System B and the missing <detail>

      Examples:
        | detail |
        | title  |
        | scope  |

    Scenario: Identify an unexplained visual convention
      Given the author uses a custom line convention in View A without an explanation in its key
      When the author reviews View A's lint findings
      Then a finding identifies the unexplained convention in View A's diagram key

    Scenario Outline: Identify an incomplete architectural element
      Given the active container diagram contains the container with identifier "container-b"
      And its <detail> is missing
      When the author reviews the diagram's lint findings
      Then a finding identifies "container-b" and its missing <detail>

      Examples:
        | detail         |
        | name           |
        | responsibility |
        | technology     |

    Scenario: Identify a missing communication mechanism
      Given Application C calls Application B across processes and the arrow has no protocol or undecided indication
      When the author reviews the container diagram's findings
      Then a finding identifies the missing communication mechanism on that arrow

    Scenario: Record a technology decision as undecided
      Given the technology for "container-b" is explicitly marked undecided
      When the author reviews the active container diagram's lint findings
      Then "container-b" is not reported as having an empty technology description

    Scenario: Clear a finding by correcting the drawing
      Given lint identifies the outgoing Application C to Application B arrow as unlabelled
      When the author labels it "Requests data"
      Then the drawing displays "Requests data" in the direction of Application B
      And the missing-label finding is cleared

    Scenario: Save work that still has findings
      Given a desktop model has an unlabelled Application C to Application B arrow reported by lint
      When the author saves the model to a chosen writable file
      Then that file opens with the unlabelled arrow intact
      And lint still identifies that arrow

  Rule: An export reproduces the selected drawing as authored
    Scenario Outline: Publish an unfinished diagram with its appearance and key
      Given "View A" is the selected diagram with Application B coloured orange
      And its visible detail includes a curved labelled arrow and a note beside the application
      And its edited key explains the orange colour as "Reviewed"
      And one other arrow still has a missing-label finding
      When the author exports View A as <format>
      Then the <format> output shows the View A title, orange application, curved labelled arrow and note in their authored arrangement
      And its key shows the orange sample with "Reviewed"
      And it includes the unlabelled arrow as drawn

      Examples:
        | format |
        | SVG    |
        | PNG    |
        | PDF    |

    Scenario: Export the displayed level of detail
      Given System A is collapsed in the system context diagram and its Application C is hidden
      When the author exports that diagram as SVG
      Then the exported drawing shows System A with its visible context relationships
      And the hidden Application C is absent
