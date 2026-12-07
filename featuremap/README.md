# Featuremap

Small mindmap framework in plain HTML, CSS and JS. No build step, no dependencies.

| File | Role |
|---|---|
| `model.js` | Tree operations, branch colors, layout (no DOM) |
| `mindmap.js` | `MindMap` class: rendering, mouse and keyboard input, autosave |
| `mindmap.css` | Node and link styles |
| `filesync.js` | Save button: draft in the browser, file on Save |
| `serve.py` | Local server that also accepts the save |
| `../index.html` | The app page with toolbar, served at the site root |
| `map.json` | The map itself; see `AGENTS.md` for the format |

A map can have many roots, arranged in a widely spaced, justified grid (every row spans the same width). A root's direct children spread right, left, bottom, then top, each with its own random color that its sub-nodes inherit and growing in the same direction. A first-level node opened on its own is spread the same way, in its own color. Colors are drawn from node ids, so they look random but stay the same on every load.

ES modules need a server, so open it over HTTP (from the repo root: `make start`, then `/`).

## Usage

```js
import { MindMap } from './mindmap.js';

const map = new MindMap(document.getElementById('map'), {
  storageKey: 'my-map', // optional autosave in localStorage
  title: 'My app',      // name of the map; not drawn
});

const id = map.addRoot('Tasks'); // new root, random color
map.addChild(id, 'Add task');     // inherits the color
map.on('change', (root) => console.log(root));
```

Methods: `addRoot`, `addChild`, `addSibling`, `remove`, `rename`, `undo`, `redo`, `toggle`, `collapseAll`, `select`, `edit`, `toJSON`, `load`, `reset`, `fit`, `zoomBy`, `attach`, `togglePage`, `on('change' | 'select', fn)`.

## Phone previews

A node with a `page` (relative `.html` path) gets a **Show mockup** button. Previews start collapsed on every load, and collapsing a branch closes all previews below it; expanding one shows the mockup with an **Open** link (`togglePage(id)` does the same from code). Keep one screen per file in an area's `phones/` folder; they are copies, so edits to the original pages do not carry over.

```js
map.attach(id, 'task/phones/list.html');  // null detaches
```

## Opening one node

Roots and their direct children have their own address, such as `#/tasks` or `#/tasks/today`. Hover or select a node and use **↗** to open it alone. The breadcrumb at the top (**Full map › Tasks › Today**) goes up to any level, and the browser's Back button works too. Addresses come from node names, so renaming a node changes its address. Pass `link: (path) => href` to `MindMap` to show the links; `focus(id)`, `pathOf(id)` and `idAt(path)` do the same from code.

## Navigating

Two-finger scroll (or drag) pans, pinch zooms. With a mouse, the wheel pans and ctrl/cmd + wheel zooms.

Undo and redo are in the top bar and on cmd/ctrl + Z and shift + cmd/ctrl + Z. Every saved change is a step, including collapsing a branch; history is lost on reload.

**Collapse all** in the top bar leaves each tab and its direct children visible, folds everything below them and closes every mockup. On a first-level node opened on its own, that node stays open and its children are folded.

## Saving

Edits autosave in the browser as a draft. **Save** (or cmd/ctrl + S) writes the map to `map.json`; commit that file to keep it. If the file was changed by something else since your draft started, the first Save only warns and the second overwrites. Saving needs `make start` (`serve.py`) and works only from this machine.

## Test

```bash
node --test featuremap/model.test.mjs
```
