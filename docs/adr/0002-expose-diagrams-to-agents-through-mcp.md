---
status: accepted
---

# Expose diagrams to agents through MCP

Archie is a visual editor for the browser and desktop on Windows, macOS, and Linux. In v1, agent authoring through the Model Context Protocol (MCP) is a capability of the local desktop app. People can author models visually on both platforms.

An agent can create a diagram, define its system context, and add children to systems, containers, and components. It can read the layout and deliberately rearrange elements when asked. Adding an element and its relationships preserves the positions the author has already arranged.

## Consequences

The MCP server is an editing interface for the same diagrams that people edit visually. Changes to its tools can affect agent clients independently of changes to the visual editor.

An open canvas reflects changes to the underlying diagram live, including edits made through MCP. The user can watch an agent update the diagram as they work.

The user can follow the agent across diagrams of the model as it draws. The user can stop following and navigate independently. When the user leaves the diagram the agent was editing, the agent must pause work on that diagram. An attempted edit to that target returns an MCP error and leaves both drawings untouched.

The user can disconnect an agent and keep editing the open diagram. Disconnecting ends that agent's access. Its completed edits remain saved and stay in the current session's undo history.

## Desktop session

On desktop, the user connects their agent to the running local instance of Archie. Agent edits update the local diagram and appear immediately on its open canvas. Quitting the desktop app ends local MCP access.

If the desktop app has no model open, a connected agent can create a new model. Its system context diagram opens immediately as the active drawing. The user chooses the file location on first save.

The user chooses the active model. The agent can read that model, including its other diagrams, to find existing elements and understand their relationships. Within it, the agent can create or open the next diagram, make it active on the canvas, and then draw on it. Only the active diagram accepts an edit. Unopened library models are outside the session's scope.

## Release scope

In the first release, users prompt an external agent connected through MCP and see its edits live in Archie. Prompting an agent directly inside Archie is deferred to a future release.
