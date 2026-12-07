// Pure mindmap data and layout logic. No DOM access, so it runs in Node too.
//
// Node shape: { id, text, collapsed, children, color?, side?, page? }
// `page` is a relative path to an .html mockup shown inside the node.
//
// A map can have many roots. The object passed around as `root` is an invisible
// container: its children are the roots shown on screen. A root's direct children
// (its branches) spread in four directions. Roots and branches carry their own
// `color`, branches also a `side`; everything below a branch inherits both.

// Order in which a root's directions are filled.
export const SIDES = ['right', 'left', 'bottom', 'top'];

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|hsl\(\s*\d+(\.\d+)?[\s,]+\d+(\.\d+)?%[\s,]+\d+(\.\d+)?%\s*\))$/i;

// Relative .html paths only: no scheme or host, so imported data cannot point a frame elsewhere.
const SAFE_PAGE = /^(?!\/)[\w\-./]+\.html$/;
export const isPage = (value) => typeof value === 'string' && SAFE_PAGE.test(value);

let counter = 0;
const newId = () => `n${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const createNode = (text) => ({ id: newId(), text, collapsed: false, children: [] });

const hueOf = (color) => Number(/^hsl\(\s*(\d+)/.exec(color)?.[1] ?? NaN);
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

// Random color, kept visibly apart from the colors already in use when possible.
export function randomColor(used = [], random = Math.random) {
  const hues = used.map(hueOf).filter((h) => !Number.isNaN(h));
  let best = 0;
  let bestGap = -1;
  for (let i = 0; i < 24 && bestGap < 40; i++) {
    const hue = Math.floor(random() * 360);
    const gap = Math.min(360, ...hues.map((h) => hueGap(h, hue)));
    if (gap > bestGap) [best, bestGap] = [hue, gap];
  }
  return `hsl(${best}, ${62 + Math.floor(random() * 18)}%, ${32 + Math.floor(random() * 10)}%)`;
}

// A random sequence that is the same every time for the same text. Colors are drawn from the
// node's id, so they look random but come out the same on every load.
function seeded(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Returns { node, parent } or null.
export function find(root, id, parent = null) {
  if (root.id === id) return { node: root, parent };
  for (const child of root.children) {
    const hit = find(child, id, root);
    if (hit) return hit;
  }
  return null;
}

function paintRoot(root, node) {
  node.color ??= randomColor(root.children.map((c) => c.color).filter(Boolean), seeded(node.id));
}

// Gives a branch a side (the emptier one unless told) and a color unlike its root and siblings.
function paintBranch(owner, node, side) {
  const count = (s) => owner.children.filter((c) => c !== node && c.side === s).length;
  node.side ??= side ?? SIDES.reduce((best, s) => (count(s) < count(best) ? s : best));
  node.color ??= randomColor([owner.color, ...owner.children.map((c) => c.color)].filter(Boolean), seeded(node.id));
}

export function addChild(root, parentId, text = 'New node') {
  const hit = find(root, parentId);
  if (!hit) return null;
  const node = createNode(text);
  hit.node.children.push(node);
  hit.node.collapsed = false;
  if (hit.node === root) paintRoot(root, node);
  else if (hit.parent === root) paintBranch(hit.node, node);
  return node;
}

// Inserts right after `id`; a sibling of a root is a new root.
export function addSibling(root, id, text = 'New node') {
  const hit = find(root, id);
  if (!hit) return null;
  if (!hit.parent) return addChild(root, id, text);
  const node = createNode(text);
  hit.parent.children.splice(hit.parent.children.indexOf(hit.node) + 1, 0, node);
  if (hit.parent === root) paintRoot(root, node);
  else if (root.children.includes(hit.parent)) paintBranch(hit.parent, node, hit.node.side);
  return node;
}

// Removes a node and its subtree. Returns the id to select next, or null if nothing was removed.
export function removeNode(root, id) {
  const hit = find(root, id);
  if (!hit?.parent) return null;
  const siblings = hit.parent.children;
  const index = siblings.indexOf(hit.node);
  siblings.splice(index, 1);
  return (siblings[index] ?? siblings[index - 1] ?? hit.parent).id;
}

const slug = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'node';

// URL names for a list of siblings; repeated names get -2, -3, ...
function slugs(nodes) {
  const used = new Set();
  return nodes.map((node) => {
    const base = slug(node.text);
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}-${i}`;
    used.add(name);
    return name;
  });
}

// Only roots and their direct children have an address: "tasks" or "tasks/today".
export function pathOf(root, id) {
  const names = slugs(root.children);
  for (const [i, node] of root.children.entries()) {
    if (node.id === id) return names[i];
    const j = node.children.findIndex((c) => c.id === id);
    if (j >= 0) return `${names[i]}/${slugs(node.children)[j]}`;
  }
  return null;
}

export function idAt(root, path) {
  const [first, second, ...rest] = path.split('/').filter(Boolean);
  const node = root.children[slugs(root.children).indexOf(first)];
  if (!node || rest.length) return null;
  if (second === undefined) return node.id;
  return node.children[slugs(node.children).indexOf(second)]?.id ?? null;
}

// The tree to lay out when one node is opened on its own. It is arranged like a root: its
// children spread over the four sides, keeping its color. The map itself is not changed.
export function isolate(root, id) {
  const hit = id ? find(root, id) : null;
  if (!hit?.parent) return root;
  const { node, parent } = hit;
  if (parent === root) return { ...root, children: [node] };
  const children = node.children.map((child, i) => ({ ...child, side: SIDES[i % SIDES.length], color: node.color }));
  return { ...root, children: [{ ...node, children }] };
}

// Folds everything under the first-level nodes, leaving roots and their direct children
// visible. A first-level node opened on its own stays open and folds what is under its children.
export function collapseBelow(root, focusId = null) {
  const fold = (node) => {
    node.children.forEach(fold);
    if (node.children.length) node.collapsed = true;
  };
  const hit = focusId ? find(root, focusId) : null;
  const tops = !hit?.parent ? root.children : [hit.node];
  for (const top of tops) {
    top.collapsed = false;
    top.children.forEach(fold);
  }
}

// Validates untrusted data (imports, localStorage) and returns a clean copy. Throws if unusable.
export function normalize(data) {
  const seen = new Set();
  const walk = (raw, depth) => {
    if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') throw new Error('Invalid mindmap data');
    if (depth > 100) throw new Error('Mindmap is nested too deeply');
    const id = typeof raw.id === 'string' && raw.id && !seen.has(raw.id) ? raw.id : newId();
    seen.add(id);
    if (raw.children !== undefined && !Array.isArray(raw.children)) throw new Error('Invalid mindmap data');
    const node = { id, text: raw.text, collapsed: depth > 0 && raw.collapsed === true, children: [] };
    if (isPage(raw.page) && depth !== 1) node.page = raw.page;
    if ((depth === 1 || depth === 2) && typeof raw.color === 'string' && SAFE_COLOR.test(raw.color)) node.color = raw.color;
    if (depth === 2 && SIDES.includes(raw.side)) node.side = raw.side;
    node.children = (raw.children ?? []).map((c) => walk(c, depth + 1));
    return node;
  };
  const root = walk(data, 0);
  for (const node of root.children) {
    paintRoot(root, node);
    for (const branch of node.children) paintBranch(node, branch);
  }
  return root;
}

// Computes the center point of every visible node.
//
// A branch grows away from its root: left/right branches stack their children vertically,
// top/bottom branches line them up horizontally. Root trees fill a justified grid, row by
// row: every row spans the full grid width, and the roots of a row share one horizontal
// line. The grid is centered on (0, 0). `columns` defaults to a near-square grid and
// depends only on the number of roots, so expanding a node never changes a tree's row.
// `size(node)` returns { w, h }. Returns Map<id, { x, y, w, h, side, color, parentId }>.
export function layout(root, size, { gapX = 56, gapY = 14, gapLevel = 44, gapSibling = 20, gapColumn = 640, gapRow = 480, columns } = {}) {
  const out = new Map();
  const visible = (node) => (node.collapsed ? [] : node.children);

  // Measurements along a growth direction: `main` points away from the root, `cross` across it.
  const axis = (side) => {
    const flat = side === 'left' || side === 'right';
    const main = (node) => (flat ? size(node).w : size(node).h);
    const cross = (node) => (flat ? size(node).h : size(node).w);
    const gapMain = flat ? gapX : gapLevel;
    const gapCross = flat ? gapY : gapSibling;
    const stack = (nodes) => nodes.reduce((sum, n) => sum + span(n), 0) + gapCross * Math.max(0, nodes.length - 1);
    const span = (node) => Math.max(cross(node), stack(visible(node)));
    const extent = (node) => main(node) + reach(visible(node));
    const reach = (nodes) => (nodes.length ? gapMain + Math.max(...nodes.map(extent)) : 0);
    return { flat, sign: side === 'left' || side === 'top' ? -1 : 1, main, gapMain, gapCross, stack, span, reach };
  };

  // Places `nodes` side by side around `center` (cross axis), starting at `edge` (main axis).
  function place(nodes, side, edge, center, color, parentId) {
    const a = axis(side);
    let start = center - a.stack(nodes) / 2;
    for (const node of nodes) {
      const { w, h } = size(node);
      const along = edge + (a.sign * a.main(node)) / 2;
      const across = start + a.span(node) / 2;
      const nodeColor = color ?? node.color;
      out.set(node.id, { x: a.flat ? along : across, y: a.flat ? across : along, w, h, side, color: nodeColor, parentId });
      place(visible(node), side, edge + a.sign * (a.main(node) + a.gapMain), across, nodeColor, node.id);
      start += a.span(node) + a.gapCross;
    }
  }

  // How far a root tree reaches from its root's center, and where each direction starts.
  const trees = root.children.map((node) => {
    const { w, h } = size(node);
    const groups = Object.fromEntries(SIDES.map((side) => [side, visible(node).filter((c) => c.side === side)]));
    const breadth = (side) => axis(side).stack(groups[side]);
    const sideHeight = Math.max(h, breadth('left'), breadth('right'));
    // A narrow top/bottom group sits right next to the root; a wide one is pushed past the
    // left/right stacks so they cannot overlap.
    const offset = (side) => (breadth(side) > w + 2 * (gapX - gapY) ? sideHeight : h) / 2 + gapLevel;
    const far = (side) => (groups[side].length ? offset(side) + axis(side).reach(groups[side]) - gapLevel : 0);
    const half = Math.max(w, breadth('top'), breadth('bottom')) / 2;
    return {
      node,
      groups,
      offset,
      left: Math.max(half, w / 2 + axis('left').reach(groups.left)),
      right: Math.max(half, w / 2 + axis('right').reach(groups.right)),
      up: Math.max(sideHeight / 2, far('top')),
      down: Math.max(sideHeight / 2, far('bottom')),
    };
  });

  const perRow = columns ?? Math.max(1, Math.ceil(Math.sqrt(trees.length)));
  const rows = [];
  for (let i = 0; i < trees.length; i += perRow) rows.push(trees.slice(i, i + perRow));

  const width = (tree) => tree.left + tree.right;
  const total = (row) => row.reduce((sum, tree) => sum + width(tree), 0);
  const gridWidth = Math.max(0, ...rows.map((row) => total(row) + gapColumn * (row.length - 1)));
  const heights = rows.map((row) => ({ up: Math.max(...row.map((t) => t.up)), down: Math.max(...row.map((t) => t.down)) }));
  let rowTop = -(heights.reduce((sum, r) => sum + r.up + r.down, 0) + gapRow * Math.max(0, rows.length - 1)) / 2;

  rows.forEach((row, index) => {
    // Justify: share the leftover width between trees. A tree alone in its row is centered.
    const gap = row.length > 1 ? (gridWidth - total(row)) / (row.length - 1) : 0;
    let left = row.length > 1 ? -gridWidth / 2 : -width(row[0]) / 2;
    const y = rowTop + heights[index].up;

    for (const tree of row) {
      const { node, groups, offset } = tree;
      const { w, h } = size(node);
      const x = left + tree.left;
      out.set(node.id, { x, y, w, h, side: null, color: node.color, parentId: null });
      place(groups.right, 'right', x + w / 2 + gapX, y, null, node.id);
      place(groups.left, 'left', x - w / 2 - gapX, y, null, node.id);
      place(groups.bottom, 'bottom', y + offset('bottom'), x, null, node.id);
      place(groups.top, 'top', y - offset('top'), x, null, node.id);
      left += width(tree) + gap;
    }
    rowTop += heights[index].up + heights[index].down + gapRow;
  });
  return out;
}
