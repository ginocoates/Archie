Feature: Launching Archie
  Rule: The desktop app starts offline without an account
    Scenario Outline: Launch the installed app for the first time on <platform>
      Given Archie is installed on <platform> and is not running
      And the architect has no Archie account, saved models or network connection
      When the architect launches Archie
      Then the desktop app offers to create a model
      And it offers to open a local model file without signing in

      Examples:
        | platform |
        | Windows  |
        | macOS    |
        | Linux    |

    Scenario: Launch with an existing local model
      Given desktop Archie is not running and the computer is offline
      And the saved file for Model A contains a context diagram showing Person A and System A
      When the architect opens the file for Model A with Archie
      Then the desktop app opens with Model A as the active model
      And its navigator includes the saved context diagram

  Rule: The hosted app presents the entry appropriate to the browser session
    Scenario: Open the web app while signed out
      Given the visitor is online and signed out of Archie
      When the visitor opens the hosted Archie app in a browser
      Then sign-in and self-service registration are available
      And the app displays no private model content

    Scenario: Open the web app with an existing sign-in
      Given Alex has a signed-in browser session and owns the hosted model named Model A
      When Alex opens the hosted Archie app in that browser
      Then Alex's private library is accessible with Model A listed
