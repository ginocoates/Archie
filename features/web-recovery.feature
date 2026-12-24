Feature: Web editing during a connection interruption
  Rule: Pending work stays visible and recoverable in the same browser
    Scenario: Continue editing an open diagram offline
      Given Model A is open in the browser and its connection to the hosted service has dropped
      When Alex adds System B to its context diagram
      Then System B is visible in the open diagram and the edit is shown as pending
      And the hosted copy is still at its previously saved revision

    Scenario: Recover pending edits after closing the disconnected tab
      Given the hosted model named Model A contains System A
      And Alex added System B while offline and closed the tab before it could be saved to the account
      When Alex reopens Archie in the same browser while still disconnected
      Then the recovered Model A drawing contains System A and System B
      And the System B addition is shown as pending with fresh Undo and Redo histories

    Scenario: Save pending edits after reconnection
      Given Alex's open browser has a pending addition of System B to Model A
      And the hosted model has not changed since the browser disconnected
      When the connection to the hosted service is restored
      Then Model A in Alex's account contains System B
      And the browser no longer shows that edit as pending

    Scenario: Detect a conflict when another session changed the stored model
      Given Alex's disconnected browser added System B to Model A
      And another session saved Model A with another software system named System D before the browser reconnected
      When the disconnected browser reconnects
      Then it identifies the conflict and retains the pending System B edit
      And the hosted model named Model A still includes System D without the pending System B edit

    Scenario: Resolve a reconnection conflict by saving an independent model
      Given Alex is resolving a reconnect conflict with System B in the recovered drawing
      And the hosted model named Model A instead contains System D
      When Alex saves the recovered drawing independently as Model A Copy
      Then Alex's library contains Model A Copy with System B
      And Model A retains System D and does not acquire System B
