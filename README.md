# featmap

A feature map for PRD repositories: a mindmap of an app's features where each node can show its
phone mockup. Plain HTML, CSS and JS with no build step and no dependencies.

![The example map: one root per tab, with their screens as branches](docs/overview.png)

The screenshots show the bundled example, a small todo list app.

## Mockups on the map

Press **Show mockup** on any node to see its screen in place, and **Open** to view it on its own.
Each tab and first-level node also has its own address, with a breadcrumb back to the full map.

![The Tasks tab opened on its own, with three mockups expanded](docs/mockups.png)

## From PRD page to map

Start from your mockup pages, with several phones side by side:

![The example PRD page for the Tasks tab](docs/prd-page.png)

1. Copy each phone into its own file, such as `example/phones/today.html`. The original page stays
   as it is.
2. Add a node for it in `featuremap/map.json`:

   ```json
   { "id": "tasks-today", "text": "Today", "page": "example/phones/today.html", "children": [] }
   ```

An agent can do both: [AGENTS.md](AGENTS.md) has the rules for structure, naming and placement.

## Try the example

Needs `python3`.

```bash
make start
```

Open http://localhost:5765/, and `make stop` when done. Use `make start PORT=5800` if the port is
taken.

## Start your own PRD

Clone this repository and build on it:

```bash
git clone https://github.com/jekiapp/featmap.git my-prd
```

Replace the pages in `example/` with your own mockups, then ask your agent to follow
[AGENTS.md](AGENTS.md) and build the map from them.

## Editing

| Action | How |
|---|---|
| Add a child or sibling | Tab or Enter |
| Rename | Double-click or F2 |
| Remove | Delete key or the **Delete** button |
| Undo, redo | Cmd/Ctrl + Z, Shift + Cmd/Ctrl + Z |
| Fold a branch | Space, or **Collapse all** for everything |
| Move around | Drag or two-finger scroll; pinch to zoom |
| Save | **Save** or Cmd/Ctrl + S |

Edits autosave in the browser as a draft. **Save** writes them to `featuremap/map.json`; commit
that file to share them. Saving works only from the computer running the server.

## More

- [AGENTS.md](AGENTS.md): how to build and maintain a map
- [featuremap/README.md](featuremap/README.md): framework behavior and API
- Tests (needs `node`): `node --test featuremap/model.test.mjs`
