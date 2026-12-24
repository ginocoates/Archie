Feature: Working on drawings as a model grows
  The sizes below are examples for exercising the same operations on larger models.
  The product spec leaves performance targets and maximum model size unquantified.

  Rule: Navigation and editing operate on the intended drawing as other diagrams accumulate
    Scenario Outline: Navigate directly within a populated model
      Given Model A contains <count> other named diagrams in addition to View A
      And View A has a "Complete operation" message between System A and System B
      When the author chooses View A in the navigator
      Then the active drawing is View A with that "Complete operation" message

      Examples:
        | count |
        | 20    |
        | 120   |

    Scenario: Save a layout edit without losing unrelated diagrams
      Given Model A has 120 named landscapes and an active View A diagram with Application B at (20, 20)
      When the desktop author moves the application to (240, 80) in the file-backed model
      Then the reopened file shows Application B at (240, 80) in View A
      And all 120 landscapes are still present with their original contents

    Scenario: Show live progress while the rest of a large model is inactive
      Given Model A has 120 inactive diagrams and its active context diagram is open on desktop
      And a connected agent has two planned edits with an observation point between them
      When the agent submits only its first edit placing System C at (200, 100)
      Then the canvas displays System C at (200, 100) before the second edit is submitted
