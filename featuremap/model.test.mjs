// Run: node --test featuremap/model.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { addChild, addSibling, collapseBelow, createNode, find, idAt, isolate, layout, pathOf, normalize, randomColor, removeNode } from './model.js';
import { signature } from './filesync.js';

test('each root gets its own random color', () => {
  const root = createNode('map');
  const roots = [1, 2, 3, 4].map(() => addChild(root, root.id));
  assert.equal(new Set(roots.map((r) => r.color)).size, 4);
});

test('roots fill a justified grid', () => {
  const root = createNode('map');
  const roots = [1, 2, 3, 4, 5].map(() => addChild(root, root.id));
  // The second row is wider, so the first one has to stretch to match it.
  const positions = layout(root, (n) => ({ w: n === roots[3] ? 400 : 100, h: 30 }));
  const [a, b, c, d, e] = roots.map((r) => positions.get(r.id));
  assert.equal(positions.has(root.id), false);
  assert.equal(a.parentId, null);
  assert.ok(a.y === b.y && b.y === c.y && d.y === e.y && d.y > a.y);
  assert.ok(a.x < b.x && b.x < c.x && d.x < e.x);
  assert.equal(a.x - a.w / 2, d.x - d.w / 2);
  assert.equal(c.x + c.w / 2, e.x + e.w / 2);
});

test('top and bottom branches grow vertically, with children side by side', () => {
  const root = createNode('map');
  const tab = addChild(root, root.id);
  const branches = [1, 2, 3, 4].map(() => addChild(root, tab.id));
  const [, , bottom, top] = branches;
  const down = [addChild(root, bottom.id), addChild(root, bottom.id)];
  const up = addChild(root, top.id);
  const positions = layout(root, () => ({ w: 100, h: 30 }));
  const at = (node) => positions.get(node.id);
  assert.ok(down.every((n) => at(n).y > at(bottom).y));
  assert.equal(at(down[0]).y, at(down[1]).y);
  assert.ok(at(down[0]).x < at(down[1]).x);
  assert.ok(at(up).y < at(top).y);
});

test('neighbouring root trees do not overlap, whatever their branches', () => {
  const root = createNode('map');
  const roots = [1, 2, 3, 4].map(() => addChild(root, root.id));
  for (const r of roots) {
    for (let i = 0; i < 9; i++) {
      const branch = addChild(root, r.id);
      for (let j = 0; j < 3; j++) addChild(root, addChild(root, branch.id).id);
    }
  }
  const all = [...layout(root, () => ({ w: 100, h: 30 })).values()];
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 30);
    }
  }
});

test('first-level nodes fill four directions, each with its own color', () => {
  const root = createNode('map');
  const tab = addChild(root, root.id);
  const branches = [1, 2, 3, 4].map(() => addChild(root, tab.id));
  assert.deepEqual(branches.map((b) => b.side), ['right', 'left', 'bottom', 'top']);
  assert.equal(addChild(root, tab.id).side, 'right');
  tab.children.pop();
  assert.equal(new Set([tab.color, ...branches.map((b) => b.color)]).size, 5);
  const leaf = addChild(root, branches[1].id);
  const positions = layout(root, () => ({ w: 100, h: 30 }));
  const at = (node) => positions.get(node.id);
  assert.ok(at(branches[0]).x > at(tab).x);
  assert.ok(at(branches[1]).x < at(tab).x);
  assert.ok(at(branches[2]).y > at(tab).y);
  assert.ok(at(branches[3]).y < at(tab).y);
  assert.ok(positions.get(leaf.id).x < positions.get(branches[1].id).x);
  assert.equal(positions.get(leaf.id).color, branches[1].color);

  const sibling = addSibling(root, branches[1].id);
  assert.equal(sibling.side, 'left');
  assert.notEqual(sibling.color, branches[1].color);
});

test('colors differ between creations', () => {
  const colors = new Set(Array.from({ length: 50 }, () => randomColor()));
  assert.ok(colors.size > 40);
});

test('nodes below a first-level node inherit its color', () => {
  const root = createNode('map');
  const branch = addChild(root, addChild(root, root.id).id);
  const leaf = addChild(root, addChild(root, branch.id).id);
  assert.equal(leaf.color, undefined);
  const positions = layout(root, () => ({ w: 100, h: 30 }));
  assert.equal(positions.get(leaf.id).color, branch.color);
});

test('a sibling of a root is a new root right after it, with its own color', () => {
  const root = createNode('root');
  const a = addChild(root, root.id);
  addChild(root, root.id);
  const b = addSibling(root, a.id);
  assert.equal(root.children[1], b);
  assert.notEqual(b.color, a.color);
});

test('remove drops the subtree, including a whole root, but never the container', () => {
  const root = createNode('root');
  const a = addChild(root, root.id);
  const leaf = addChild(root, a.id);
  assert.equal(removeNode(root, root.id), null);
  assert.equal(removeNode(root, a.id), root.id);
  assert.equal(find(root, leaf.id), null);
});

test('layout hides collapsed children and does not overlap nodes', () => {
  const root = createNode('root');
  for (let i = 0; i < 4; i++) {
    const branch = addChild(root, root.id);
    for (let j = 0; j < 3; j++) addChild(root, branch.id);
  }
  const size = () => ({ w: 100, h: 30 });
  const all = [...layout(root, size).values()];
  assert.equal(all.length, 16);
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 30);
    }
  }
  root.children[0].collapsed = true;
  assert.equal(layout(root, size).size, 13);
});

test('normalize round-trips a map and rejects or cleans bad input', () => {
  const root = createNode('root');
  addChild(root, addChild(root, root.id).id);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(root))), root);
  assert.throws(() => normalize({ nope: true }));
  assert.throws(() => normalize({ text: 'x', children: 'y' }));
  assert.equal(normalize({ text: 'r', page: '../task/phones/list.html' }).page, '../task/phones/list.html');
  for (const page of ['javascript:alert(1)', 'https://x.test/a.html', '//x.test/a.html', '/a.html']) {
    assert.equal(normalize({ text: 'r', page }).page, undefined);
  }
  const cleaned = normalize({ text: 'r', children: [{ text: 'a', color: 'red;background:url(x)' }] });
  assert.match(cleaned.children[0].color, /^hsl\(/);
});

test('roots and their children have addresses that lead back to them', () => {
  const root = createNode('map');
  const tab = addChild(root, root.id, 'Lists');
  const first = addChild(root, tab.id, 'Shared: by me');
  const twin = addChild(root, tab.id, 'Shared by me');
  const deep = addChild(root, first.id, 'Day');
  assert.equal(pathOf(root, tab.id), 'lists');
  assert.equal(pathOf(root, first.id), 'lists/shared-by-me');
  assert.equal(pathOf(root, twin.id), 'lists/shared-by-me-2');
  assert.equal(pathOf(root, deep.id), null);
  assert.equal(idAt(root, 'lists/shared-by-me-2'), twin.id);
  assert.equal(idAt(root, 'lists'), tab.id);
  for (const path of ['', 'nope', 'lists/nope', 'lists/shared-by-me/day']) assert.equal(idAt(root, path), null);
});

test('a node opened on its own is laid out without the rest of the map', () => {
  const root = createNode('map');
  const tab = addChild(root, root.id);
  addChild(root, root.id);
  const branches = [1, 2].map(() => addChild(root, tab.id));
  const leaf = addChild(root, branches[1].id);
  const size = () => ({ w: 100, h: 30 });
  assert.equal(layout(isolate(root, tab.id), size).size, 4);
  const positions = layout(isolate(root, branches[1].id), size);
  assert.deepEqual([...positions.keys()], [branches[1].id, leaf.id]);
  assert.ok(positions.get(leaf.id).x > positions.get(branches[1].id).x);
  assert.equal(positions.get(leaf.id).color, branches[1].color);
  assert.equal(leaf.side, undefined);
  assert.equal(isolate(root, null), root);
});

test('collapse all folds everything under the first-level nodes', () => {
  const root = createNode('map');
  const tab = addChild(root, root.id);
  const branch = addChild(root, tab.id);
  const child = addChild(root, branch.id);
  addChild(root, child.id);
  const leaf = addChild(root, tab.id);
  tab.collapsed = true;
  collapseBelow(root);
  assert.deepEqual([tab, branch, child, leaf].map((n) => n.collapsed), [false, true, true, false]);
  // Opened on its own, the first-level node stays open.
  collapseBelow(root, branch.id);
  assert.deepEqual([branch, child].map((n) => n.collapsed), [false, true]);
});

test('a map that leaves colors out still compares equal to itself', () => {
  const data = { id: 'm', text: 'm', children: [{ id: 'a', text: 'A', children: [{ id: 'b', text: 'B' }] }] };
  assert.equal(signature(data), signature(data));
  assert.notEqual(signature(data), signature({ ...data, text: 'other' }));
});

test('a first-level node opened on its own spreads its children like a root', () => {
  const data = { id: 'm', text: 'm', children: [{ id: 't', text: 'T', children: [{ id: 'b', text: 'B', children: [1, 2, 3, 4, 5].map((i) => ({ id: `c${i}`, text: 'c' })) }] }] };
  const view = () => isolate(normalize(data), 'b').children[0].children;
  assert.deepEqual(view().map((c) => c.side), ['right', 'left', 'bottom', 'top', 'right']);
  assert.equal(new Set(view().map((c) => c.color)).size, 1);
  assert.deepEqual(view(), view()); // the same colors and sides on every load
  assert.equal(normalize(data).children[0].color, normalize(data).children[0].color);
});
