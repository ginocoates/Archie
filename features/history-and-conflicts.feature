Feature: Session history and competing model edits
  Rule: A model has one ordered history for human and agent edits in the session
    Scenario: One completed drag creates one undoable action
      Given Application B is at (20, 40) and the model's Undo history is empty
      When the architect drags it through (50, 60) and releases it at (100, 80)
      Then Application B is at (100, 80)
      And Undo names one move of Application B

    Scenario: Undo the last MCP call before the preceding human edit
      Given the architect placed Application B and the agent subsequently connected Application B to Data Store B in one call
      When the architect chooses Undo
      Then the connection is removed and Application B remains
      And the next Undo identifies the placement of Application B

    Scenario: Separate editing calls can be undone separately
      Given the agent created Application B in one call and added "Writes" from Application B to Data Store B in its next call
      When the architect chooses Undo once
      Then "Writes" is removed
      And Application B and Data Store B remain on the drawing

    Scenario: Restore the most recently undone agent edit
      Given an agent's "Writes" arrow from Application B to Data Store B was undone in this session
      And no new edit has followed
      When the architect chooses Redo
      Then "Writes" is visible from Application B to Data Store B again
      And Undo identifies the restored arrow addition

    Scenario: A new edit clears Redo
      Given adding Data Store B was undone and can be redone
      When the architect adds System C instead
      Then System C is visible, Data Store B is absent and Redo is unavailable

    Scenario: Reading the model does not displace the latest edit
      Given the agent is connected and the latest edit added System C
      When the agent inspects the active model
      Then Undo still identifies adding System C as the latest edit

    Scenario: Histories are scoped to the model
      Given in the open session Model A has an undoable rename of Application B
      And Model B is active and has no edits in this session
      When the architect inspects Undo for Model B
      Then no Model A edit is available for Undo in Model B

    Scenario: Reopen a saved desktop model with fresh histories
      Given a saved desktop model contains Application B and its last edit adding Data Store B was undone before the app closed
      When the architect reopens the model in a new desktop session
      Then the model contains Application B and lacks Data Store B
      And neither Undo nor Redo has an entry

    Scenario: Reopen a hosted model with fresh histories
      Given a hosted model was saved with System C present after an edit in a now-closed web session
      When the architect opens that model in a new web session
      Then System C is present and Undo and Redo are empty

  Rule: The first accepted edit advances the revision of the entire model
    Scenario: Reject a desktop agent's stale edit even on a different element
      Given the agent read a model with System B and System A on its active diagram
      And the architect has since renamed System A to Renamed System A
      When the agent submits the rename System B to System D against the revision it read
      Then MCP reports a revision conflict
      And System B and Renamed System A retain their names
      And Undo still identifies the successful rename to Renamed System A

    Scenario: Reject the entire stale canvas edit on desktop
      Given the architect began aligning Application B and Data Store B before the agent added System C to the active model
      When the architect submits the alignment against the earlier revision
      Then the architect sees a conflict and System C remains in the model
      And neither Application B nor Data Store B has moved and Undo still identifies the addition of System C

    Scenario: Reject a stale save from another web session
      Given an author's second web session has already saved the model with System A renamed to Renamed System A
      When the first session submits a rename of System B based on the previous revision
      Then that save reports a conflict
      And the hosted model still shows System B and Renamed System A

    Scenario: Retry after reading the new revision
      Given the agent's rename was rejected as stale
      And it has read the current model showing Renamed System A and System B on the active diagram
      When it submits a new rename of System B to System D against that revision
      Then the active drawing shows Renamed System A and System D
      And Undo identifies the accepted rename to System D
