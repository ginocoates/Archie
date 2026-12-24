Feature: Describe interactions using UML sequence notation

  Rule: Participants show the span of their lifetime on the diagram

    Scenario: Distinguish an actor from an object instance
      Given the sequence has an actor named "Customer" and a lifeline named "cart : Cart"
      When the architect opens the sequence diagram
      Then Customer is drawn as an actor
      And cart : Cart has a participant head and a dashed lifeline

    Scenario: Show the execution span of a participant
      Given Cart receives "validate" and returns "valid"
      When the architect places an activation on Cart from "validate" to "valid"
      Then Cart has an execution bar covering that interval

    Scenario: Create and destroy a participant during an interaction
      Given Order does not exist before "create order"
      When the sequence contains "create order" to Order and "delete order" to Order
      Then Order's participant head starts at "create order"
      And Order's lifeline stops at the destruction cross at "delete order"

  Rule: Each message type has distinguishable notation

    Scenario: Compare synchronous, asynchronous and return messages
      Given Cart calls Pricing synchronously with "quote"
      And Pricing returns "total" to Cart
      And Cart sends "PriceViewed" asynchronously to Analytics
      When the architect opens the sequence diagram
      Then quote is solid with a filled arrowhead
      And total is dashed with an open arrowhead
      And PriceViewed is solid with an open arrowhead

    Scenario: Show an invocation returning to the sender's own lifeline
      Given Cart sends a self message named "recalculate"
      When the architect opens the sequence diagram
      Then recalculate loops back to Cart's lifeline

    Scenario: Omit an unknown source or destination
      Given Cart receives a found message named "refresh"
      And Cart sends a lost message named "notice"
      When the architect opens the sequence diagram
      Then refresh starts at an external endpoint and arrives at Cart
      And notice leaves Cart and ends at an external endpoint
      And neither unknown endpoint creates an extra participant

    Scenario: Guard a message
      Given the diagram contains the message "reserve stock"
      When the architect gives the message the guard "inStock"
      Then the message displays "[inStock]"

  Rule: Frames and annotations explain the interaction without becoming participants

    Scenario: Attach a message to the interaction boundary
      Given the titled interaction "Place order" is shown in an sd frame
      And the frame has a gate named "order submitted"
      When a message connects that gate to Order
      Then its external end is attached to the frame at that gate
      And its other end is attached to Order's lifeline

    Scenario: Show mutually exclusive operands
      Given the interaction contains a stock check
      When the architect frames it as an alt with "inStock" and "else" operands
      Then the frame is labelled "alt"
      And the operands are separated and display "[inStock]" and "[else]"

    Scenario Outline: Identify a combined fragment's control operator
      Given the architect has selected a span of the sequence
      When the architect creates a combined fragment with operator "<operator>"
      Then the frame is labelled "<notation>"

      Examples:
        | operator        | notation |
        | opt             | opt      |
        | loop            | loop     |
        | par             | par      |
        | break           | break    |
        | neg             | neg      |
        | Critical region | critical |

    Scenario: Reuse another sequence
      Given the model contains the sequence diagram "Verify customer"
      When the architect adds an interaction reference to "Verify customer"
      Then the frame is labelled "ref" and identifies "Verify customer"

    Scenario: Display a timing bound
      Given the sequence contains "request quote" and "return quote"
      When the architect annotates their elapsed time with "0–250 ms"
      Then the duration annotation identifies the interval and displays "0–250 ms"

    Scenario: Add a free-text note
      Given the architect is editing a sequence diagram
      When the architect places a note reading "All amounts include GST"
      Then the note text appears without adding a message or a participant

  Rule: The editor and MCP can author the same sequence model

    Scenario: Edit notation without a separate modal
      Given the architect has placed a fragment from the sequence palette
      When the architect selects that fragment and updates its guard in Properties
      Then the diagram shows the new guard
      And no edit dialog opens

    Scenario: Read a sequence authored through MCP
      Given an agent has a sequence diagram with Customer and Order lifelines
      When the agent places a typed asynchronous message and a guarded fragment using MCP
      Then the next diagram read identifies the message type, endpoints, fragment operator and guard
      And the editor renders those elements on the sequence

    Scenario: Keep earlier sequence diagrams readable
      Given a saved model has sequence messages with no explicit UML message type
      When the architect opens that model
      Then the messages keep their endpoints, labels and order

    Scenario: Export the notation visible on the canvas
      Given the sequence shows a participant, an activation and a guarded fragment
      When the architect exports the diagram
      Then the participant, activation and guarded fragment are visible in the export
