Feature: Portable editable model files
  Rule: One readable file describes both the architecture and the authored drawings
    Scenario: Export the active model as an editable handoff
      Given Model A contains Application A inside System A and a deployment instance of that application on Host A
      When the architect exports Model A as an editable model file
      Then opening that single file in a fresh Archie session shows Application A inside System A
      And the instance inspected on Host A refers to that same container

    Scenario: Read architectural meaning and geometry from the native YAML
      Given Model A contains System B with application "container-b" and data store "store-b"
      And their relationship "relationship-b" points from the application to the store
      And View A depicts "container-b" at (40, 60) sized 180 by 80
      When an engineer reads the exported model file with an independent YAML reader
      Then the file identifies System B as the application's owner and both endpoints of "relationship-b"
      And the View A depiction of "container-b" specifies its position and dimensions
      And all of that information is available in the single file

    Scenario: Import a desktop file into a private web account
      Given a desktop author has exported Model A containing the following diagrams
        | kind           | authored content                             |
        | system context | Person A uses System A                       |
        | container      | Application A inside System A                |
        | component      | Component A inside Application A             |
        | code           | Class D implements Interface C               |
        | landscape      | Landscape A includes System A and System D   |
        | dynamic        | View A shows "Start" before "Finish"         |
        | deployment     | Environment B places Application A on Host A |
      And Bea is signed in to a web account that does not contain Model A
      When Bea imports the file into her account
      Then Bea's imported Model A opens with all seven listed drawings and their authored content
      And the imported Application A in Environment B refers to the Application A defined inside System A

    Scenario: Open a web export on a different offline desktop
      Given Alex exported a hosted model containing numbered View A and the View B sequence diagram
      And an offline desktop without an account has only that file
      When its author opens the transferred file in Archie
      Then View A has its numbered-arrow style and View B retains its lifelines and ordered messages
      And both diagrams are editable in the local model

    Scenario: Preserve relationship detail and element geometry across transfer
      Given an exported model has the parent arrow "Uses the system" with child "Sends input" to Application C
      And its container diagram has Application C at (40, 60) sized 180 by 80
      And "Sends input" follows a curved path with its label above the arrow
      When a recipient imports the model
      Then expanding System A shows the original parent-child grouping with the same endpoints and labels
      And Application C retains that position and size
      And "Sends input" retains its curved path and label placement

    Scenario: Preserve local appearance on the return trip
      Given a model imported from desktop has been saved on web with an Archie-supplied theme
      And View A has an orange application, a group "Group B", a note "Review in June" and the key entry "Orange = reviewed"
      And View B shows the same application in the theme colour
      When the architect opens the web export on a different desktop
      Then both drawings use the saved model theme
      And View A retains its orange application, group, note and edited key
      And View B retains its theme colour

    Scenario: Preserve placement and replica counts across transfer
      Given a web export shows Environment A with one application instance on Test Host and Environment B with four on Host A
      When an architect imports the file on desktop
      Then Environment A shows one on Test Host and Environment B shows four on Host A
      And both deployments refer to the same exported container definition

    Scenario: Share a model whose diagrams have lint findings
      Given the exported Model A has an unlabelled arrow from System A to System B
      When another author imports that file
      Then the imported model contains that arrow with its label still empty
      And the corresponding diagram's lint panel identifies the missing label

    Scenario: Develop an imported copy independently
      Given Bea imported Alex's file containing "container-b" with name Application B
      When Bea renames "container-b" to Renamed Application B in her imported model
      Then Bea's copy displays Renamed Application B
      And Alex's file still opens with Application B under the same identifier

    Scenario: Keep session history out of a shared file
      Given a desktop author has exported Model A with an undoable edit that added System B
      When a recipient opens the file in a fresh session
      Then System B is present and neither Undo nor Redo offers the sender's edits

  Rule: Compatibility failures preserve the source file and existing work
    Scenario: Open a model from a supported earlier file format
      Given a file in a supported earlier format contains System A and Application C at (80, 100) inside it
      When the author opens the file in the newer Archie release
      Then the model displays System A with Application C in the original position inside its boundary

    Scenario: Reject malformed YAML without replacing a working model
      Given the author is editing the saved model named Model A with View A open
      And a separate file contains malformed YAML with an unterminated quoted string
      When the author attempts to open that file
      Then Archie reports that the file cannot be read as a model
      And Model A still opens with View A and the malformed file's contents are unchanged

    Scenario: Reject content the current release cannot preserve
      Given a newer model file contains a diagram capability this release cannot preserve
      And autosave is enabled for the user's open Model A
      When the user attempts to import the newer file
      Then Archie reports the incompatibility before writing to either file
      And Model A and the newer source both retain their original contents
