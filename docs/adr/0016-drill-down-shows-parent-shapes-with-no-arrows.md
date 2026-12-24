---
status: accepted
---

# Drill-down shows parent shapes with no arrows

When an author drills into a scoped view, only immediate-parent shapes connected to the drilled element on the parent drawing render outside the boundary (ADR 0015). A parent shape also stays visible if it is already the endpoint of a relationship drawn in the child, so filtering never removes a drawn connection. Unconnected parent shapes remain in the model and on the parent drawing. Earlier ancestors never contribute depictions, and hidden shapes do not affect the fitted boundaries. **No inherited arrows render**: the model arrows that touch the scope element and are not placed on it — the parent summaries this boundary inherits — stay in the scene index so a committed child can name its parent, but nothing traces them onto the canvas. The drill-down reads as "this level's parts inside, the parent context outside", with no dashed ghost lines competing for attention.

To recreate a connection, choose **Arrow**, then pick the source and target. A placed shape or a visible parent-context shape can be either endpoint. Parent-context shapes can be selected by mouse or keyboard without opening their editable Properties on the child drawing. If a connectable shape is selected, Arrow or the Option key starts at that shape immediately. The former **Connect from here** context-menu action and **Connect to container** Properties action are not needed.

This supersedes the presentation route of [Group child arrows under a parent arrow](0004-group-child-arrows-under-a-parent-arrow.md): the explicit parent grouping stays (the model field and the "Child of" readback are unchanged), but the subdued trace, its selection surface and the "Connect to container" action are retired. Splitting a parent arrow into children is not offered: the author recreates each connection from scratch. The rule applies at each successive level of the C4 hierarchy, mirroring ADR 0004's scope.