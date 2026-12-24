Feature: Themes, diagram-specific notation and keys
  Rule: A single supplied theme governs the model's default appearance
    Scenario: Change theme across two diagrams
      Given Landscape A and View A use the model theme's default colours and line styles
      When the architect applies a different supplied theme to the model
      Then the default elements and arrows in both diagrams use the new theme's colours and line styles
      And both retain their authored positions and arrow paths

    Scenario: Override a colour in a single diagram
      Given Application B appears with its default colour in View A and View B
      When the architect colours Application B orange in View A
      Then View A shows the orange application
      And View B shows the application in the theme colour

    Scenario: Preserve an explicit relationship colour when switching themes
      Given "Sends a request" has an orange override in View A
      And "Stores a record" in the same drawing uses the previous theme's default
      When the architect changes the model theme
      Then "Sends a request" is still orange in View A
      And "Stores a record" uses the new theme default

    Scenario: Restore the active theme's colour on an element
      Given View A shows Application B in orange after a model theme change
      When the architect restores the theme colour on that depiction
      Then Application B uses the current theme's colour for a container in View A

    Scenario: Distinguish an external participant by its border and icon
      Given System C appears in the context diagram
      When the architect applies a chosen icon and border style to System C
      Then System C shows that icon and border alongside its system name

  Rule: Each diagram explains the conventions it uses
    Scenario: Give a structural diagram its title and scope
      Given Model A's active system context diagram shows System A and two external participants
      When the architect describes the diagram with title "Context A" and scope "Scope A"
      Then readers of that diagram can identify its title as "Context A" and its scope as "Scope A"

    Scenario: Apply a custom line style to a relationship
      Given Landscape A shows a solid arrow labelled "Requests a service" from System A to System B
      When the architect sets that arrow's line style to dashed
      Then Landscape A shows a dashed "Requests a service" arrow with its head still at System B

    Scenario: Generate a key scoped to the current diagram
      Given the context diagram uses person and software-system symbols
      And the Environment B diagram also uses an infrastructure-node icon
      When the architect inspects the context diagram's generated key
      Then the key explains its person and software-system symbols
      And it omits the infrastructure-node icon used only in Environment B

    Scenario: Provide the author's meaning for a line style
      Given a landscape uses a dashed line and its generated key contains that line sample
      When the architect describes that sample as "External connection"
      Then the key shows the dashed sample with the author's explanation

    Scenario: Explain a project abbreviation
      Given a diagram labels a participant EXT
      When the architect adds "EXT means external system" to the diagram key
      Then the drawing's key includes that explanation

    Scenario: Preserve the meaning of a diagram without colour cues
      Given a context diagram identifies Person A as a person and System A as a software system
      And an arrow from Person A to System A is labelled "Sends input"
      When the architect views its printable diagram in greyscale
      Then the names and kinds of both participants are readable
      And the arrowhead and label show that the person sends input to the software system
