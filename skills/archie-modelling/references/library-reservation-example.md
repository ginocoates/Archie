# Example: show how a library reservation is allocated

- In the context use `archie_add_system` with `focal: true` for **Library Reservations** if the model lacks a focal system. Place **Patron** with `archie_add_person` and the external **Messaging Service** with `archie_add_system`. Add named arrows, for example **Patron → Library Reservations: Reserves books**.
- Activate the focal system's container drawing. Place **Reservations Web App** and **Reservations Store** with `archie_add_container`. Use `shape: "cylinder"` for the store; list an actual technology if known. Pass both `width` and `height` or neither. Put the cards far enough apart for the arrow label. Take the returned `elementId` values for the endpoints.
- Add **Reservations Web App → Reservations Store: Records holds** with `archie_add_relationship`. For example, with a fresh inspection and known PostgreSQL design, send these arguments (placeholder values represent live data):
  ```json
  {
    "modelId": "<modelId>",
    "diagramId": "<activeDrawing.id>",
    "inspectionId": "<inspectionId>",
    "revision": 5,
    "navigationGeneration": 2,
    "requestId": "library-record-hold",
    "source": "<web-app elementId>",
    "target": "<store elementId>",
    "label": "Records holds",
    "protocol": "SQL"
  }
  ```
- On the web app's component drawing, use `archie_add_component` for **Reservation Endpoint** and **Hold Allocator**. Connect the components with **Requests a hold**. If C4 is in scope, use `archie_add_code_construct` to depict the actual code constructs, such as a function for `allocateHold()`. If the live client does not support the construct, use the editor or document the limitation. A note about a function is not a Function depiction.
