# Archie

Archie is an open-source editor for drawing and sharing software architecture with the [C4 model](https://c4model.com/). Start with a system context, drill into containers and components, and document the code-level design in the same model.

![Archie desktop showing its own system context diagram, with the shape palette, model navigator, and diagram key](docs/screenshots/archie-system-context.png)

*Archie documenting its own architecture. Open the [editable architecture model](docs/Archie%20%E2%80%94%20Production%20Architecture.archie.yaml) to explore the drawings.*

## What you can do

- Draw system context, container, component, and code diagrams. Add system landscapes, numbered interactions or sequence diagrams, and deployment views.
- Reuse the same elements across diagrams while keeping each drawing’s layout, colours, and notes independent.
- Work offline on desktop with local YAML files, or work in the browser without an account and export an editable copy.
- Export a drawing as SVG, PNG, or PDF, or export the populated drawings in a model as one PDF.
- Let a local MCP agent inspect and edit a desktop model after you approve the connection.

<details>
<summary>See the container view</summary>

![Archie’s container diagram showing the desktop editor, local MCP bridge, web editor, hosted application, and their stores](docs/screenshots/archie-containers.png)

</details>

## Build and run locally

Use Node.js 22.23.1 (see [`.nvmrc`](.nvmrc)) and pnpm 11.1.1. From the repository root, install the workspace dependencies.

```sh
pnpm install --frozen-lockfile
```

### Desktop

The desktop build needs a native C compiler. Use the Xcode command-line tools on macOS, a Visual Studio developer command prompt on Windows, or the distribution’s compiler tools on Linux.

```sh
pnpm --filter @archie/desktop run build
pnpm --filter @archie/desktop run start
```

Choose **Create model** to start drawing, or use **File → Open…** to open a YAML model. Use **File → Save As…** if you want to make an independent copy of the sample before editing it.

To build an installer for the current platform, run `pnpm package:desktop`. The installer goes into `apps/desktop/out/make/`. Linux packaging needs the Debian packaging tools. On macOS, open the DMG and drag Archie into Applications.

### Web

```sh
pnpm dev
```

Open the local address printed by Next.js. In local mode, Archie saves to the current browser. Use **File → Browser models…** to switch models and **File → Export → Editable model…** to keep a portable copy. See the [hosted account guide](docs/hosted-accounts.md) for the optional hosted mode.

## Model with an MCP agent

The [desktop MCP guide](docs/agents/local-mcp.md) shows how to connect an agent to Archie. The [Archie modelling skill](skills/archie-modelling/SKILL.md) and [C4 modelling skill](skills/c4-modelling/SKILL.md) help agents choose and author the right diagrams.

```sh
pnpm skills:publish --list
pnpm skills:publish
```

The first command previews the available skills. The second runs Vercel’s Skills CLI from this checkout. Add `--global` to install them at user scope.

## Documentation and contributing

- [Documentation index](docs/README.md) for architecture, supported formats, hosting, and verification
- [Contributing guide](docs/contributing.md) for setup, checks, and pull requests
- [v1 roadmap](roadmap.md) for product scope and acceptance scenarios

Archie is available under the [MIT License](LICENSE). The bundled fonts and icons include their own license notices.
