# Building a featuremap

Instructions for an agent adding a featuremap to a PRD (mockup) repository: a mindmap of the
app's features in which each node shows one mockup screen.

The framework is plain HTML, CSS and JS with no build step and no dependencies. You do not need
to change it to build a map; your work is the **phone files** and **`featuremap/map.json`**.

## Set up

**In a clone of featmap** (a new PRD): everything is already in place. Replace `example/` with
the PRD's own pages, and replace the todo map in `featuremap/map.json`. Give its top object a
new `id` and the app's name; the browser draft is stored under that id.

**In an existing PRD repository:** from the featmap folder, run

```bash
./install.sh /path/to/prd-repo
```

It never overwrites an existing file. Work on a separate branch or git worktree if the user wants
to try it without touching their main checkout.

Either way, `make start`, then open `http://localhost:5765/`.

## Build the map

### 1. Find the structure

- Read the PRD pages first. If the real app's source is available, read it too: it says which
  design was built.
- One **root** per main tab (or main area) of the app. Roots have **no mockup**.
- A tab's main screen is a child of its root, not the root itself.
- First-level nodes are the main screens or flows (aim for 3 to 8). States, variants and next
  steps nest below them, in the order the user meets them.
- Split by who uses it when the screens differ by role (for example **Owner View** and
  **Guest View**).
- Where several flows split by the same types, use the same type nodes in the same order
  everywhere (for example Once and Repeat).

### 2. Make one file per phone

`<area>/phones/<kebab-name>.html`, one for each distinct phone mockup.

- Copy the screen out of its page. **Leave the original pages untouched.**
- Keep the page's `<head>` styles, only that one `.phone` element, and only the script it needs.
- Add: `body { min-height: 0 } .phone { width: 360px; height: 800px; margin: 0 auto }`
  `@media (min-width: 400px) { body { padding: 24px 0 } }`. Previews are 360 × 800.
- Fix asset paths and links for the new folder depth. Links between screens point to sibling
  phone files.
- Check that it looks like the original: some content is drawn by script, and some styles depend
  on wrapper classes.
- A state that matters (empty, error, a different choice selected) gets its own file. Previews
  cannot be clicked, so a hidden state is invisible on the map.

### 3. Write `featuremap/map.json`

```json
{ "id": "my-app-map", "text": "App name", "collapsed": false, "children": [
  { "id": "tasks", "text": "Tasks", "collapsed": false, "color": "hsl(220, 55%, 42%)", "children": [
    { "id": "tasks-today", "text": "Today", "collapsed": false,
      "page": "task/phones/today.html", "children": [] }
  ] }
] }
```

- The top object is an invisible container; its children are the roots you see.
- `id` must be unique and must never change once the map is in use.
- `page` is a path from the repo root, with no leading slash and no query string.
- `color` and `side` (roots and first-level nodes) may be left out; they are picked on load.
- A node without `page` is a plain grouping node.

The featmap repository is a worked example (a small todo app: mockup pages in `example/`, one file per phone in
`example/phones/`, then `featuremap/map.json`): a screen with its empty
and all-done states, a choice between two types with a failure below one, and a split by role.

## Naming and placement rules

These come from correcting a real map. Follow them.

- **Names are short and say what the user is doing or choosing**: "Add task", "Repeat". Avoid
  widget names ("sheet", "dialog") and do not repeat the parent's name.
- **Siblings that are alternatives are named in parallel** ("Once" / "Repeat").
- Use the words the team already uses. If the user renames a node, that name wins.
- **A screen belongs to the flow the user is in when they see it.** A reminder picked while
  adding a task goes under adding a task, not under settings, even if a PRD page shows them
  together.
- Never move a mixed "proposal" or "impact" page into the map as one branch. Place each of its
  screens in the flow it belongs to.
- Proposals and old designs that were not built, or that were replaced, do not belong in the
  map. Say what you found and **ask before removing** anything.
- When a mockup and its design note or the real app disagree, say so. Do not silently pick one.
- Do not invent screens or states. If the user asks for one that has no mockup, make the phone
  file from the closest existing screen and say that the original PRD page does not have it.

## Editing a map that is already in use

The browser keeps an autosaved draft, and **Save** writes it to `map.json`.

- A draft with unsaved edits wins over the file. Before editing `map.json` yourself, ask the
  user to Save; after editing, ask them to reload.
- If they have unsaved edits you also need, apply your change through `window.map` in their
  page (`rename`, `attach`, `addChild`, `toJSON` + `load`) and make the same change in the file.
  Do not clear their browser storage.
- Edit the file in place: keep ids, two-space indent and a final newline.
- Removing a node does not delete its phone file. Say which files are no longer on the map.
- Renaming a root or first-level node changes its address.

## What the framework already does

Do not rebuild these:

- Mockups are collapsed on load, with **Show mockup**, **Hide mockup** and **Open**. Folding a
  branch closes the mockups below it.
- Branch colors are picked at random per first-level node and inherited. Layout is automatic:
  roots in a spaced grid, branches to the right, left, bottom and top.
- Each root and first-level node has its own address, with a breadcrumb back up.
- Top bar: Undo, Redo, Collapse all, Delete, Save.

Details are in [featuremap/README.md](featuremap/README.md).

## Check before you finish

1. `node --test featuremap/model.test.mjs`
2. Every `page` in `map.json` exists, and every phone file you made is on the map (or you say
   why not).
3. Open the map in a browser: expand a few mockups, open one tab on its own, and look for
   console errors and missing images.
4. Report what you left out and what you could not make look like the original.

Commit only when the user asks. Never commit `.server.log`.
