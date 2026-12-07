// MindMap: DOM view and interactions on top of model.js.
import { addChild, addSibling, createNode, find, idAt, isPage, isolate, layout, normalize, pathOf, removeNode, collapseBelow } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2.5;
const MAX_HISTORY = 100;
// Phone mockups are authored 360px wide and rendered as scaled-down previews.
const PAGE_WIDTH = 360;
const PAGE_HEIGHT = 800;
const PAGE_SCALE = 0.4;

const el = (tag, className, parent) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  parent?.append(node);
  return node;
};

export class MindMap {
  // options: data (tree to start with), storageKey (autosave to localStorage), title,
  // link (path => href; gives roots and their children a link to open them on their own)
  // `this.root` is an invisible container; its children are the roots on screen.
  constructor(container, { data, storageKey, title = 'Mindmap', link } = {}) {
    this.container = container;
    this.storageKey = storageKey;
    this.title = title;
    this.link = link;
    // Node shown on its own, or null for the whole map.
    this.focusId = null;
    this.listeners = {};
    this.elements = new Map();
    // Node ids whose phone preview is expanded. View state only: every load starts collapsed.
    this.openPages = new Set();
    this.view = { x: 0, y: 0, k: 1 };
    this.editingId = null;
    this.centered = false;

    container.classList.add('mm');
    container.tabIndex = 0;
    this.stage = el('div', 'mm-stage', container);
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.classList.add('mm-links');
    this.stage.append(this.svg);

    this.root = this.#restore() ?? (data ? normalize(data) : createNode(title));
    this.selectedId = this.root.children[0]?.id ?? null;
    // Undo history: whole-map snapshots, kept until the page is closed.
    this.past = [];
    this.future = [];
    this.snapshot = JSON.stringify(this.root);

    this.#bindEvents();
    this.resizer = new ResizeObserver(() => this.#centerOnce());
    this.resizer.observe(container);
    document.fonts?.ready.then(() => this.render());
    this.render();
    this.#centerOnce();
  }

  // ---- public API ----

  // Events: 'change' (tree edited), 'select' (selected node id changed). Returns an unsubscribe function.
  on(event, handler) {
    (this.listeners[event] ??= new Set()).add(handler);
    return () => this.listeners[event].delete(handler);
  }

  pathOf(id) {
    return pathOf(this.root, id);
  }

  idAt(path) {
    return idAt(this.root, path);
  }

  // Shows a root or one of its children alone; null (or any other node) shows the whole map.
  focus(id = null) {
    const next = id && this.pathOf(id) ? id : null;
    if (next === this.focusId) return;
    this.#finishEdit(true);
    this.focusId = next;
    if (next) this.selectedId = next;
    this.render();
    this.fit();
    this.#emit('select', this.selectedId);
  }

  addRoot(text) {
    if (this.focusId) return null; // it would not be visible
    return this.#added(addChild(this.root, this.root.id, text));
  }

  addChild(parentId = this.selectedId, text) {
    return this.#added(addChild(this.root, parentId, text));
  }

  addSibling(id = this.selectedId, text) {
    if (id === this.focusId) return null;
    return this.#added(addSibling(this.root, id, text));
  }

  remove(id = this.selectedId) {
    if (id === this.focusId) return false;
    const next = removeNode(this.root, id);
    if (!next) return false;
    // Removing the last root leaves nothing to select.
    this.selectedId = next === this.root.id ? null : next;
    this.#changed();
    this.#emit('select', this.selectedId);
    return true;
  }

  rename(id, text) {
    const hit = find(this.root, id);
    const value = text.trim();
    if (!hit || !value || value === hit.node.text) return this.render();
    hit.node.text = value;
    this.#changed();
  }

  // Shows a mockup page (relative .html path) inside a node; pass null to detach.
  attach(id, page) {
    const hit = find(this.root, id);
    if (!hit || (page && !isPage(page))) return false;
    if (page && this.root.children.some((c) => c.id === id)) return false;
    if (page) hit.node.page = page;
    else delete hit.node.page;
    this.#changed();
    return true;
  }

  // Expands or collapses the phone preview of a node, keeping that node where it is on screen.
  togglePage(id = this.selectedId) {
    if (!find(this.root, id)?.node.page) return;
    if (!this.openPages.delete(id)) this.openPages.add(id);
    const before = this.positions.get(id);
    this.render();
    const after = this.positions.get(id);
    if (!before || !after) return;
    // Anchor the edge facing the parent (a root: top center), so the node grows away from it.
    const ax = { left: 0.5, right: -0.5 }[after.side] ?? 0;
    const ay = after.side === 'top' ? 0.5 : -0.5;
    this.view.x += (before.x + ax * before.w - (after.x + ax * after.w)) * this.view.k;
    this.view.y += (before.y + ay * before.h - (after.y + ay * after.h)) * this.view.k;
    this.#applyView();
  }

  toggle(id = this.selectedId) {
    const hit = find(this.root, id);
    if (!hit?.parent || !hit.node.children.length) return;
    hit.node.collapsed = !hit.node.collapsed;
    if (hit.node.collapsed) this.#closePages(hit.node.children);
    // A selection hidden by the fold moves up to the folded node.
    if (hit.node.collapsed && find(hit.node, this.selectedId)) this.select(id);
    this.#changed();
  }

  // Collapses everything under the first-level nodes and closes every mockup.
  collapseAll() {
    this.#finishEdit(true);
    // The tree nearest the middle of the screen stays where it is.
    const { x, y, k } = this.view;
    const cx = (this.container.clientWidth / 2 - x) / k;
    const cy = (this.container.clientHeight / 2 - y) / k;
    const distance = ([, p]) => Math.hypot(p.x - cx, p.y - cy);
    const [anchor, before] = [...this.positions]
      .filter(([, p]) => !p.parentId)
      .sort((a, b) => distance(a) - distance(b))[0] ?? [];
    collapseBelow(this.root, this.focusId);
    this.openPages.clear();
    this.#changed();
    const after = this.positions.get(anchor);
    if (after) {
      this.view.x += (before.x - after.x) * k;
      this.view.y += (before.y - after.y) * k;
      this.#applyView();
    }
    // A selection hidden by the fold moves up to the nearest node still shown.
    let hit = find(this.root, this.selectedId);
    while (hit?.parent && !this.positions.has(hit.node.id)) hit = find(this.root, hit.parent.id);
    if (hit?.parent) this.select(hit.node.id);
  }

  select(id) {
    if (id === this.root.id || id === this.selectedId || !find(this.root, id)) return;
    this.selectedId = id;
    this.render();
    this.#emit('select', id);
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    this.#travel(this.past, this.future);
  }

  redo() {
    this.#travel(this.future, this.past);
  }

  toJSON() {
    return structuredClone(this.root);
  }

  // Replaces the whole map. Throws on invalid data and leaves the current map untouched.
  load(data) {
    const root = normalize(data);
    this.#finishEdit(false);
    this.root = root;
    this.openPages.clear();
    this.focusId = null;
    this.selectedId = root.children[0]?.id ?? null;
    this.#changed();
    this.#emit('select', this.selectedId);
    this.fit();
  }

  // Clears the map; add roots again with addRoot().
  reset() {
    this.load(createNode(this.title));
  }

  // Pans and zooms so the whole map is visible (never zooms in past 100%).
  fit(padding = 48) {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !this.positions?.size) return;
    const boxes = [...this.positions.values()];
    const left = Math.min(...boxes.map((p) => p.x - p.w / 2));
    const right = Math.max(...boxes.map((p) => p.x + p.w / 2));
    const top = Math.min(...boxes.map((p) => p.y - p.h / 2));
    const bottom = Math.max(...boxes.map((p) => p.y + p.h / 2));
    const k = Math.max(MIN_ZOOM, Math.min(1, (width - 2 * padding) / (right - left), (height - 2 * padding) / (bottom - top)));
    this.view = { k, x: width / 2 - ((left + right) / 2) * k, y: height / 2 - ((top + bottom) / 2) * k };
    this.#applyView();
  }

  zoomBy(factor, cx = this.container.clientWidth / 2, cy = this.container.clientHeight / 2) {
    const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.view.k * factor));
    const ratio = k / this.view.k;
    this.view = { k, x: cx - (cx - this.view.x) * ratio, y: cy - (cy - this.view.y) * ratio };
    this.#applyView();
  }

  edit(id = this.selectedId) {
    if (this.editingId === id) return;
    this.#finishEdit(true);
    this.select(id);
    const label = this.elements.get(id)?.label;
    if (!label) return;
    this.editingId = id;
    label.contentEditable = 'plaintext-only';
    label.focus();
    getSelection().selectAllChildren(label);
  }

  // ---- rendering ----

  render() {
    const visible = [];
    const walk = (node, depth) => {
      visible.push([node, depth]);
      if (!node.collapsed) node.children.forEach((c) => walk(c, depth + 1));
    };
    const shown = isolate(this.root, this.focusId);
    const branchFocus = Boolean(this.focusId) && !this.root.children.some((c) => c.id === this.focusId);
    shown.children.forEach((node) => walk(node, branchFocus ? 2 : 1));

    const alive = new Set(visible.map(([node]) => node.id));
    for (const [id, item] of this.elements) {
      if (!alive.has(id)) {
        item.box.remove();
        this.elements.delete(id);
      }
    }

    // First pass: content, so sizes can be measured. Second pass: positions.
    for (const [node, depth] of visible) {
      const item = this.elements.get(node.id) ?? this.#createElement(node.id);
      item.box.className = `mm-node mm-depth-${Math.min(depth, 3)}`;
      item.box.classList.toggle('is-selected', node.id === this.selectedId);
      if (node.id !== this.editingId) item.label.textContent = node.text;
      item.toggle.hidden = !node.children.length;
      item.toggle.textContent = node.collapsed ? String(node.children.length) : '−';
      item.toggle.title = node.collapsed ? 'Expand' : 'Collapse';
      const path = this.link && depth <= 2 && node.id !== this.focusId ? this.pathOf(node.id) : null;
      item.open.hidden = !path;
      if (path) item.open.href = this.link(path);
      const page = depth === 1 ? null : node.page;
      this.#renderPage(item, page, page && this.openPages.has(node.id));
    }

    this.positions = layout(shown, (node) => {
      const { box } = this.elements.get(node.id);
      return { w: box.offsetWidth, h: box.offsetHeight };
    });

    const links = [];
    for (const [id, p] of this.positions) {
      const { box } = this.elements.get(id);
      box.style.transform = `translate(${p.x - p.w / 2}px, ${p.y - p.h / 2}px)`;
      box.style.setProperty('--branch', p.color);
      box.dataset.side = p.side ?? 'root';
      if (p.parentId) links.push(this.#link(this.positions.get(p.parentId), p));
    }
    this.svg.replaceChildren(...links);
  }

  #createElement(id) {
    const box = el('div', 'mm-node', this.stage);
    box.dataset.id = id;
    const label = el('span', 'mm-label', box);
    const toggle = el('button', 'mm-toggle', box);
    toggle.type = 'button';
    const add = el('button', 'mm-add', box);
    add.type = 'button';
    add.textContent = '+';
    add.title = 'Add child (Tab)';
    const open = el('a', 'mm-focus', box);
    open.textContent = '\u2197';
    open.title = 'Open on its own';
    open.setAttribute('aria-label', open.title);
    const item = { box, label, toggle, open };
    this.elements.set(id, item);
    return item;
  }

  // The toggle button persists and the frame is only built when expanded or when the page
  // changes, so re-renders never reload it and keyboard focus stays on the button.
  #renderPage(item, page, open) {
    if (item.page !== page) {
      item.preview?.remove();
      item.preview = item.body = item.link = null;
      item.page = page;
      if (page) {
        item.preview = el('div', 'mm-page', item.box);
        item.actions = el('div', 'mm-page-actions', item.preview);
        el('button', 'mm-page-toggle', item.actions).type = 'button';
      }
    }
    if (!page) return;
    const button = item.actions.firstChild;
    button.textContent = open ? 'Hide mockup \u25b4' : 'Show mockup \u25be';
    button.setAttribute('aria-expanded', String(open));
    if (!open) {
      item.body?.remove();
      item.link?.remove();
      item.body = item.link = null;
      return;
    }
    if (item.body) return;
    // The screen goes above the actions row, so Hide and Open sit together underneath.
    item.body = el('div', 'mm-page-window');
    item.preview.prepend(item.body);
    const screen = item.body;
    screen.style.width = `${PAGE_WIDTH * PAGE_SCALE}px`;
    screen.style.height = `${PAGE_HEIGHT * PAGE_SCALE}px`;
    const frame = el('iframe', '', screen);
    frame.src = page;
    frame.title = page;
    frame.tabIndex = -1;
    frame.width = PAGE_WIDTH;
    frame.height = PAGE_HEIGHT;
    frame.style.transform = `scale(${PAGE_SCALE})`;
    const link = (item.link = el('a', 'mm-open', item.actions));
    link.href = page;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open \u2197';
  }

  #link(from, to) {
    const flat = to.side === 'left' || to.side === 'right';
    const dir = to.side === 'left' || to.side === 'top' ? -1 : 1;
    const path = document.createElementNS(SVG, 'path');
    if (flat) {
      const x1 = from.x + (dir * from.w) / 2;
      const x2 = to.x - (dir * to.w) / 2;
      const mid = (x1 + x2) / 2;
      path.setAttribute('d', `M ${x1} ${from.y} C ${mid} ${from.y}, ${mid} ${to.y}, ${x2} ${to.y}`);
    } else {
      const y1 = from.y + (dir * from.h) / 2;
      const y2 = to.y - (dir * to.h) / 2;
      const mid = (y1 + y2) / 2;
      path.setAttribute('d', `M ${from.x} ${y1} C ${from.x} ${mid}, ${to.x} ${mid}, ${to.x} ${y2}`);
    }
    path.style.stroke = to.color;
    return path;
  }

  #applyView() {
    const { x, y, k } = this.view;
    this.stage.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.container.style.backgroundPosition = `${x}px ${y}px`;
  }

  #centerOnce() {
    if (this.centered || !this.container.clientWidth) return;
    this.centered = true;
    this.render();
    this.fit();
  }

  // Pans just enough to bring a node into view.
  #reveal(id, margin = 32) {
    const p = this.positions.get(id);
    if (!p) return;
    const { x, y, k } = this.view;
    const shift = (start, end, size) => (start < margin ? margin - start : end > size - margin ? size - margin - end : 0);
    this.view.x += shift(x + (p.x - p.w / 2) * k, x + (p.x + p.w / 2) * k, this.container.clientWidth);
    this.view.y += shift(y + (p.y - p.h / 2) * k, y + (p.y + p.h / 2) * k, this.container.clientHeight);
    this.#applyView();
  }

  // ---- state ----

  // Collapsing a branch also closes every mockup under it, so it reopens compact.
  #closePages(nodes) {
    for (const node of nodes) {
      this.openPages.delete(node.id);
      this.#closePages(node.children);
    }
  }

  #emit(event, payload) {
    this.listeners[event]?.forEach((handler) => handler(payload));
  }

  #changed() {
    const next = JSON.stringify(this.root);
    if (next !== this.snapshot) {
      this.past.push(this.snapshot);
      if (this.past.length > MAX_HISTORY) this.past.shift();
      this.future = [];
      this.snapshot = next;
    }
    this.render();
    this.#save();
    this.#emit('change', this.root);
  }

  #save() {
    if (!this.storageKey) return;
    try {
      localStorage.setItem(this.storageKey, this.snapshot);
    } catch (error) {
      console.warn('MindMap autosave failed', error);
    }
  }

  // Moves one step between the undo and redo stacks.
  #travel(from, to) {
    this.#finishEdit(true);
    if (!from.length) return;
    to.push(this.snapshot);
    this.snapshot = from.pop();
    this.root = normalize(JSON.parse(this.snapshot));
    if (this.focusId && !this.pathOf(this.focusId)) this.focusId = null;
    if (!find(this.root, this.selectedId)) this.selectedId = this.focusId ?? this.root.children[0]?.id ?? null;
    this.render();
    this.#reveal(this.selectedId);
    this.#save();
    this.#emit('change', this.root);
    this.#emit('select', this.selectedId);
  }

  #restore() {
    if (!this.storageKey) return null;
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (!saved) return null;
      const root = normalize(JSON.parse(saved));
      // Keep any colors and sides just assigned to an older save, so they don't change on reload.
      localStorage.setItem(this.storageKey, JSON.stringify(root));
      return root;
    } catch (error) {
      console.warn('MindMap could not restore the saved map', error);
      return null;
    }
  }

  #added(node) {
    if (!node) return null;
    this.selectedId = node.id;
    this.#changed();
    this.#reveal(node.id);
    this.#emit('select', node.id);
    return node.id;
  }

  #finishEdit(commit) {
    const id = this.editingId;
    if (!id) return;
    this.editingId = null;
    const label = this.elements.get(id)?.label;
    if (!label) return;
    const text = label.textContent;
    label.contentEditable = 'false';
    getSelection().removeAllRanges();
    if (commit) this.rename(id, text);
    else this.render();
  }

  // ---- input ----

  #bindEvents() {
    const { container } = this;
    const idOf = (event) => event.target.closest?.('.mm-node')?.dataset.id;
    let pan = null;

    container.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const id = idOf(event);
      if (this.editingId && id === this.editingId && !event.target.closest('button')) return;
      this.#finishEdit(true);
      // Keep keyboard shortcuts working after clicking the map.
      event.preventDefault();
      container.focus({ preventScroll: true });
      if (id) return this.select(id);
      pan = { x: event.clientX - this.view.x, y: event.clientY - this.view.y };
      container.setPointerCapture(event.pointerId);
      container.classList.add('is-panning');
    });

    container.addEventListener('pointermove', (event) => {
      if (!pan) return;
      this.view.x = event.clientX - pan.x;
      this.view.y = event.clientY - pan.y;
      this.#applyView();
    });

    const endPan = () => {
      pan = null;
      container.classList.remove('is-panning');
    };
    container.addEventListener('pointerup', endPan);
    container.addEventListener('pointercancel', endPan);

    container.addEventListener('click', (event) => {
      const id = idOf(event);
      if (!id) return;
      if (event.target.closest('.mm-add')) this.edit(this.addChild(id));
      else if (event.target.closest('.mm-toggle')) this.toggle(id);
      else if (event.target.closest('.mm-page-toggle')) this.togglePage(id);
    });

    container.addEventListener('dblclick', (event) => {
      const id = idOf(event);
      if (id && !event.target.closest('button, a')) this.edit(id);
    });

    const local = (event) => {
      const rect = container.getBoundingClientRect();
      return [event.clientX - rect.left, event.clientY - rect.top];
    };

    // Two-finger scroll pans; pinch zooms (browsers report it as ctrl+wheel).
    container.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const unit = event.deltaMode === 1 ? 16 : 1; // some mice report lines, not pixels
        if (event.ctrlKey || event.metaKey) {
          // Capped so ctrl+mouse wheel, with its large steps, does not jump.
          const delta = Math.max(-30, Math.min(30, event.deltaY * unit));
          this.zoomBy(Math.exp(-delta * 0.015), ...local(event));
          return;
        }
        this.view.x -= event.deltaX * unit;
        this.view.y -= event.deltaY * unit;
        this.#applyView();
      },
      { passive: false },
    );

    // Safari reports pinch as gesture events instead.
    let pinch = 1;
    container.addEventListener('gesturestart', (event) => {
      event.preventDefault();
      pinch = 1;
    });
    container.addEventListener('gesturechange', (event) => {
      event.preventDefault();
      this.zoomBy(event.scale / pinch, ...local(event));
      pinch = event.scale;
    });

    container.addEventListener('input', () => this.render());
    container.addEventListener('focusout', (event) => {
      if (event.target.isContentEditable) this.#finishEdit(true);
    });
    container.addEventListener('keydown', (event) => this.#onKey(event));
  }

  #onKey(event) {
    if (event.isComposing || event.altKey) return;
    if (event.metaKey || event.ctrlKey) {
      // While renaming, the browser's own text undo applies.
      const key = event.key.toLowerCase();
      if (this.editingId || (key !== 'z' && key !== 'y')) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) this.redo();
      else this.undo();
      return;
    }

    if (this.editingId) {
      if (event.key !== 'Enter' && event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      const id = this.editingId;
      this.#finishEdit(event.key !== 'Escape');
      this.container.focus({ preventScroll: true });
      if (event.key === 'Tab') this.edit(this.addChild(id));
      return;
    }

    // Buttons and links keep their normal Enter / Space behaviour.
    if (event.target.closest('button, a')) return;

    const actions = {
      Tab: () => this.edit(this.addChild()),
      Enter: () => this.edit(this.addSibling()),
      F2: () => this.edit(),
      Delete: () => this.remove(),
      Backspace: () => this.remove(),
      ' ': () => this.toggle(),
      ArrowLeft: () => this.#navigate('left'),
      ArrowRight: () => this.#navigate('right'),
      ArrowUp: () => this.#navigate('up'),
      ArrowDown: () => this.#navigate('down'),
    };
    // Shift+Tab is left alone so keyboard users can leave the canvas.
    if (!actions[event.key] || (event.key === 'Tab' && event.shiftKey)) return;
    event.preventDefault();
    actions[event.key]();
  }

  // Arrows follow the screen: away from the parent goes to a child, toward it goes back,
  // across moves between siblings. On a root they enter that direction's branches, or move
  // to the previous/next root when it has none there.
  #navigate(direction) {
    const side = { up: 'top', down: 'bottom', left: 'left', right: 'right' }[direction];
    const step = direction === 'up' || direction === 'left' ? -1 : 1;
    const hit = find(this.root, this.selectedId);
    const neighbour = (list) => list[list.indexOf(hit.node) + step];
    const own = this.positions.get(this.selectedId)?.side;
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
    let target;
    if (!hit) {
      target = this.root.children[0];
    } else if (this.focusId ? hit.node.id === this.focusId : hit.parent === this.root) {
      const into = !hit.node.collapsed && hit.node.children.find((c) => this.positions.get(c.id)?.side === side);
      target = into || (!this.focusId && neighbour(this.root.children));
    } else if (side === own) {
      target = hit.node.collapsed ? null : hit.node.children[0];
    } else if (side === opposite[own]) {
      target = hit.parent;
    } else {
      target = neighbour(hit.parent.children.filter((n) => this.positions.get(n.id)?.side === own));
    }
    if (!target || !this.positions.has(target.id)) return;
    this.select(target.id);
    this.#reveal(target.id);
  }
}
