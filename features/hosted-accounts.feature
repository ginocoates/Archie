Feature: Private hosted model libraries
  Rule: An engineer can obtain and recover an individual web account
    Scenario: Register without an invitation
      Given Alex has no Archie account or invitation
      When Alex completes self-service registration with their own account details
      Then Alex's account grants access to Alex's private model library

    Scenario: Sign in to a previously used account
      Given Alex owns the private model named Model A and is signed out
      When Alex signs in with their account credentials
      Then Alex's library shows Model A

    Scenario: Refuse credentials that do not authenticate the owner
      Given Alex owns Model A and the visitor is signed out
      When the visitor attempts to sign in as Alex using invalid credentials
      Then the sign-in is refused and the visitor receives no content from Model A

    Scenario: Recover access to existing models
      Given Alex has lost access to their account which owns Model A
      And Alex has supplied the proof of ownership required by account recovery
      When Alex completes account recovery
      Then signing in with the recovered account shows Model A in Alex's private library

  Rule: Hosted models belong to their account owner
    Scenario: Create a named private model
      Given Alex is signed in with an empty hosted library
      When Alex creates the model named Model A
      Then Alex's library includes Model A and its editable system context diagram opens

    Scenario: Open the saved content from the library
      Given Alex's saved Model A contains System A and System B
      When Alex opens Model A from their library
      Then its drawing shows System A and System B

    Scenario: Keep a completed online edit in the owner's account
      Given Alex is online and editing the saved model named Model A in their browser
      When Alex adds System C to the context diagram
      Then after the edit is reported saved a fresh session for Alex opens Model A with System C

    Scenario: Deny another account access to a private model
      Given Alex owns Model A and Bea is signed in to her own account
      When Bea requests Alex's Model A
      Then she receives no model content and Model A remains private to Alex

    Scenario: Deny access while signed out
      Given Alex's Model A is private and the visitor is signed out
      When the visitor requests Model A
      Then the visitor receives no content from Model A

    Scenario: Protect another owner's model from changes
      Given Alex's private model named Model A contains System A and Bea is signed in to a separate account
      When Bea requests a rename of System A in Alex's model
      Then the edit is refused and Alex's saved model still contains System A under its original name

    Scenario: Preview deletion of a hosted model
      Given Alex owns Model A with diagrams View A and Environment B
      When Alex requests deletion of Model A
      Then the confirmation identifies Model A and both diagrams
      And Model A is still present pending confirmation

    Scenario: Keep a hosted model when its owner cancels
      Given Alex is reviewing confirmation for deleting Model A
      When Alex cancels
      Then Model A and all its diagrams remain in Alex's library

    Scenario: Remove the whole model after confirmation
      Given Alex owns Model A and Model B and is reviewing deletion of Model A
      When Alex confirms the deletion
      Then Model A and its diagrams are absent from Alex's account
      And Model B is still available
