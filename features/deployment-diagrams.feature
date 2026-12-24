Feature: Deployment of system and container instances
  Rule: An environment has one diagram with its own nodes and placements
    Scenario: Start the first environment for the authored design
      Given Model A defines Application A and has no deployment diagrams
      When the architect creates a deployment diagram for Environment A
      Then Environment A opens as an editable deployment diagram and the navigator lists a single deployment diagram for that environment

    Scenario: Draw the host for the application
      Given Environment A is an empty deployment diagram
      When the architect draws the deployment node Test Host in Environment A
      Then Environment A shows Test Host as a deployment node

    Scenario: Nest an application runtime inside a host
      Given the deployment diagram for Environment B shows the deployment node Host A
      When the architect draws Runtime A as a deployment node inside Host A
      Then the diagram shows Runtime A nested in the boundary of Host A in Environment B

    Scenario: Place an infrastructure node in an environment
      Given the architect is drawing Environment B with the deployment node Host A
      When the architect places an infrastructure node named Node A in Environment B
      Then the drawing distinguishes the infrastructure node from the Host A deployment node

    Scenario: Add a deployment diagram for a second environment
      Given Environment A shows one instance of Application B on Test Host
      When the architect creates the deployment diagram for Environment B
      Then the navigator shows one deployment diagram for Environment B and one for Environment A
      And the Test Host placement remains in Environment A

    Scenario: Place a container instance in a nested execution environment
      Given Environment B has Runtime A nested inside Host A
      And Application B is a container defined in System B
      When the architect deploys an instance of Application B on Runtime A
      Then the Environment B drawing shows the application instance within Runtime A within Host A
      And the instance refers to Application B in the model

    Scenario: A named environment has only one deployment drawing
      Given Environment B already has a deployment diagram showing an application instance on Host A
      When the architect requests a deployment diagram for Environment B again
      Then the model still has exactly one Environment B deployment diagram
      And that diagram retains the application instance on Host A

    Scenario: Deploy an instance of an entire system
      Given Environment B contains External Host and the model contains the software system named System C
      When the architect places an instance of System C on External Host
      Then Environment B shows an instance of System C inside External Host

    Scenario: Connect infrastructure to a deployment node
      Given Environment B contains infrastructure node Node A and deployment node Host A
      When the architect connects Node A to Host A with "Forwards Protocol B traffic"
      Then the Environment B drawing shows the labelled connection pointing to Host A

    Scenario: Count replicas on specified hosts
      Given Environment B has Hosts A, B and C, each with four instances of the same Application B
      And Environment A has one instance on Test Host
      When the architect opens Environment B
      Then the drawing shows four Application B instances on each of the three named hosts
      And the three hosts are distinguishable from the twelve application instances

    Scenario: Change a replica count in one environment
      Given Environment B and Environment A each show one Application B instance on their respective hosts
      When the architect changes the Environment B instance count to four
      Then Environment B shows four on its host
      And Environment A still shows one on its host

    Scenario: Move one individually placed replica
      Given Environment B shows two individually placed Application B instances on Host A and an empty Host B
      When the architect moves the second instance to Host B
      Then Environment B shows one instance on each host
      And both instances still refer to the same container, Application B

    Scenario: Rename a deployment diagram
      Given the deployment diagram for Environment A contains an application instance on Test Host
      When the architect renames the diagram to "Renamed Environment A"
      Then the navigator lists Renamed Environment A in place of Environment A
      And its application instance remains on Test Host

    Scenario: Delete an environment's drawing
      Given Environment A and Environment B each contain placements of Application B
      When the architect deletes the deployment diagram for Environment A
      Then the Environment A drawing and its placements are absent from the model
      And Application B and its Environment B placements are intact

    Scenario: Restore environment-specific placements
      Given the latest edit deleted Environment B with four Application B instances on Host A
      When the architect chooses Undo
      Then the Environment B diagram returns with the same count on Host A
