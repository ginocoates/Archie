Feature: Local files, autosave and recovery on desktop
  Rule: The author owns the file and can work offline
    Scenario Outline: First save without an account or internet
      Given desktop Archie is running on <platform> without an account or network connection
      And a new model named Model A shows Person A and System A on its context diagram
      When the user first saves Model A to a chosen writable project file
      Then that file opens offline with Person A and System A in the context diagram

      Examples:
        | platform |
        | Windows  |
        | macOS    |
        | Linux    |

    Scenario: Autosave a completed canvas edit to the original project file
      Given the architect opened Model A from an existing project file containing System A
      When the architect renames System A to Renamed System A on the canvas
      Then the file at the original path opens with Renamed System A in place of System A

    Scenario: Autosave a completed local agent edit offline
      Given desktop Archie and its connected local agent are offline with an active file-backed model
      When the agent adds System B to the active context diagram
      Then System B appears on the canvas and in the model file at the opened path

    Scenario: Save As writes the authored model to a new path
      Given the open file for Model A contains System A at (80, 100) in its context diagram
      When the architect uses Save As to write Model A Copy at a different path
      Then both files open with System A at (80, 100)
      And the original is still available at its original path

    Scenario: Save As leaves an independent original
      Given a saved model contains System A and the architect has opened its independent Save As copy named "Model A Copy"
      When the architect renames System A to Renamed System A in Model A Copy
      Then Model A Copy opens with Renamed System A and the original file still opens with System A

    Scenario: Forget a library entry without deleting its file
      Given the local library lists Model A saved at a project path
      When the architect removes Model A from the library
      Then Model A is absent from the library
      And its file at the project path still opens with its original diagrams

    Scenario: Reopen a local model from the library
      Given the desktop app is offline and its library lists Model A, a closed model containing Application A inside System A
      When the architect opens Model A from the local library
      Then Model A is active and drilling into System A reveals the saved Application A

  Rule: External file changes suspend autosave until the author resolves them
    Scenario: Preserve an externally replaced file
      Given Model A is open with System A
      When another program replaces the open file with a valid version naming that system Renamed System A
      Then Archie reports the external change and pauses autosave
      And the file on disk still contains Renamed System A while the open work remains available

    Scenario: Load the external version after a disk conflict
      Given autosave is paused after an external replacement of System A by Renamed System A
      When the architect chooses to load the disk version
      Then the open context diagram shows Renamed System A in place of System A

    Scenario: Save open work separately after an external replacement
      Given autosave is paused with System A in the open model and Renamed System A in the replaced file
      When the architect saves the open work to a separate writable file
      Then the new file opens with System A
      And the replaced file still opens with Renamed System A

  Rule: Save failures preserve both the previous file and recoverable work
    Scenario: Report a failed autosave without corrupting the original
      Given Model A was saved with System A and its save location has become unwritable
      When the architect adds System B to the drawing
      Then the app reports unsaved work and still shows System B
      And the last saved file remains readable with System A and without System B

    Scenario: Recover by retrying a failed save
      Given a failed autosave left System B unsaved in Model A
      And its original save location is writable again
      When the architect retries the save
      Then the original file opens with System B
      And the edit is no longer marked unsaved

    Scenario: Recover to another location while the original remains unwritable
      Given Model A has unsaved System B after a failed autosave and the original still contains only System A
      When the architect saves the open model to another writable path
      Then the new file opens with System A and System B
      And the original file still opens with only System A

    Scenario: Return to the drawing on closing with unsaved work
      Given a failed save left System B unsaved and the app is asking what to do before closing
      When the architect chooses to return to the drawing
      Then Model A remains open with System B marked unsaved

    Scenario: Save outstanding work on close
      Given System B remains unsaved and the architect is closing Model A
      And the chosen file location is writable again
      When the architect chooses to save before closing
      Then the saved file opens with System B in Model A

    Scenario: Explicitly discard outstanding work on close
      Given the last saved model contains System A and a later addition of System B failed to save
      When the architect explicitly discards the unsaved work on close
      Then the model closes and its file still opens with System A alone
