# featmap

A featuremap framework for PRD repositories: a mindmap of an app's features where each node
shows a phone mockup. Plain HTML, CSS and JS; needs only `python3` to serve (`node` to test).

## Try the example

```bash
make start
```

Then open http://localhost:5765/. The example is a small todo list app. It shows a screen with its states, a choice between two
types, and a split by role; the PRD mockup pages are
`example/tasks.html`, `lists.html` and `settings.html`, each phone on them is copied into
`example/phones/`, and `featuremap/map.json` links those files. (`make stop` when done; `make start PORT=5800` if the port is taken).

## Add it to a PRD repository

```bash
./install.sh /path/to/prd-repo
```

Then ask your agent to follow `featuremap/AGENTS.md` and build the map from the mockups.

- [AGENTS.md](AGENTS.md): how to build and maintain a map
- [featuremap/README.md](featuremap/README.md): framework behavior and API
