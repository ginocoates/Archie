# Archie

Archie documents software architecture using C4 notation.

## Language

**Model**:
The top-level, self-contained description of a software architecture in Archie. A **Model** contains its C4 hierarchy, relationships, diagrams, and authored layouts. Separate models evolve independently.

**Local library**:
The collection of **Models** the user has saved in desktop Archie, including those whose canvases are closed.

**C4 hierarchy**:
The levels of detail within a **Model** are system context, container, component, and code. Double-clicking a software system drills down to its containers, double-clicking a container reveals its components, and double-clicking a component reveals its code view. An author on a lower level can go up one level to its parent.

**Navigator**:
The part of Archie that lets an author browse the architecture and open a drawing, including a landscape, dynamic, or deployment diagram. Authors can also navigate directly from elements on the canvas.

**System context view**:
The starting view of a **Model**, where the author places people and software systems and describes their relationships.

**In-place expansion**:
Revealing an element’s children inside its boundary while the surrounding elements remain visible on the same canvas.

**Ghost**:
A read-only card on an expanded view that mirrors an element from the diagram one level up. It renders as inert surrounding context outside the scope boundary, and its authored placement in the **Model** is preserved.

**Parent arrow**:
A relationship that groups the **child arrows** describing it in more detail. A system-to-system arrow can be the parent of several connections to containers inside an expanded system.

**Child arrow**:
A relationship that belongs to a specific **parent arrow** and identifies a more detailed connection within the **Model**. A child arrow can itself be a **parent arrow** at the next level of the **C4 hierarchy**.

**Diagram**:
An individual drawing of selected parts of a **Model** for a particular purpose. An element can appear in several diagrams. Each diagram has its own layout and colour overrides.

**Code view**:
The single view of a component's internal design. For example, an author can draw the classes and interfaces inside a component and show their relationships.

**Code construct**:
A design element drawn inside a **Code view**: a class, an interface, a function, a type, or a table. A **Code construct** carries the detail that identifies it — an operation signature, attributes, or table keys — and can be designed before any source code exists.

**System landscape diagram**:
A named drawing of the people, systems, and relationships within a scope chosen by the author. One architecture can contain several landscapes. Each has its own selection and layout, and references shared systems by their common identity.

**Dynamic diagram**:
A named view showing how elements of the architecture interact, in order, to carry out a particular feature or use case. At creation the author chooses a drawing with numbered interactions between freely positioned participants or a sequence diagram with lifelines. The style is fixed for that dynamic diagram. One **Model** can contain several dynamic diagrams.

An author can create a software system while drawing an interaction. The new system becomes part of the architecture immediately. The author chooses which other views show it.

**Dynamic interaction**:
An ordered step between two participants in a dynamic diagram. The author draws and labels each step independently of arrows on higher-level diagrams.

**Deployment diagram**:
A diagram of one named environment showing where instances of software systems or containers run. Each environment has one deployment diagram within the **Model**. Show replica counts and physical hosts here. A count identifies what is repeated. For example, four container instances on each of three hosts describe twelve running instances distributed across three hosts. [C4 deployment diagrams](https://c4model.com/diagrams/deployment)

**Representative depiction**:
The only shape that can serve as a relationship endpoint for an element on a **Deployment diagram**. The element’s own placement takes precedence. If the drawing shows only instances of that element, the first instance in the drawing’s authored order represents it.

**Theme**:
An Archie-supplied set of visual styles, including colours and line styles. The architect selects one theme for the entire **Model**. A colour override belongs to the depiction of an element or relationship in one **Diagram**. It survives theme changes until the architect restores the theme colour there. The same element can have different colours in different views.

**Arrow tool**:
The drawing tool an author uses to connect a source shape to a target shape. Where shapes overlap, the topmost eligible shape other than the source is the target.

**Arrow path**:
The course a relationship arrow takes between its endpoints on a drawing. An architect or agent can choose a path and position the label without changing the endpoints. New arrows default to Straight. Auto lets Archie choose the path. On the canvas, an architect can adjust the elbows of an Angled path independently or reshape a Curved path with its handle.

**Diagram key**:
The part of a **Diagram** that explains its symbols and visual conventions. Archie generates the key from the notation used in that view. The architect can edit its entries and explain any meaning they assign to a custom colour or line style.

**Note**:
Text an author places on a view to explain part of the drawing.

**Visual group**:
A labelled grouping of elements on one drawing. Moving the group moves its members together and preserves their arrangement. Ungrouping leaves the elements and relationships in place. Each element retains its place in the **C4 hierarchy**.

**Multi-selection**:
A temporary selection of several elements on a diagram. A person or a desktop agent can move the selection together, align its edges, or space its elements evenly. Each completed layout action can be undone in one step.

**View export**:
An SVG, PNG, or printable PDF of a chosen view, including its title and **diagram key**.

**Lint panel**:
Shows errors for the current drawing, such as an unlabelled relationship. Each finding identifies the affected item. With outstanding findings, an architect can still save the architecture, export the drawing as authored, and share the editable architecture file.
