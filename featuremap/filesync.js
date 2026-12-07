// Saving the map into its JSON file. The browser's autosaved copy is a draft; the file changes
// only on Save.
import { normalize } from './model.js';

// What makes two maps different. Folding a branch is not a change worth saving, and colors and
// sides are picked at random when a file leaves them out, so neither counts.
const IGNORED = new Set(['collapsed', 'color', 'side']);

export function signature(data) {
  return JSON.stringify(normalize(data), (key, value) => (IGNORED.has(key) ? undefined : value));
}

function same(a, b) {
  try {
    return signature(JSON.parse(a)) === signature(JSON.parse(b));
  } catch {
    return false;
  }
}

export class FileSync {
  // Call before creating the MindMap, so that it reads the right draft.
  static async open(url, storageKey) {
    const sync = new FileSync(url, storageKey);
    sync.file = await sync.#read();
    const draft = localStorage.getItem(storageKey);
    const base = localStorage.getItem(sync.baseKey);
    // The file changed elsewhere and the draft holds nothing of its own: take the file.
    if (sync.file && draft && base && !same(base, sync.file) && same(draft, base)) {
      localStorage.removeItem(storageKey);
    }
    // `base` is the file the draft started from; it stays put while the draft has unsaved edits.
    if (sync.file && (!draft || !base || same(draft, base))) sync.#remember(sync.file);
    return sync;
  }

  constructor(url, storageKey) {
    this.url = url;
    this.baseKey = `${storageKey}-file`;
    this.file = null;
  }

  get data() {
    return this.file ? JSON.parse(this.file) : undefined;
  }

  isDirty(data) {
    return !this.file || signature(data) !== signature(this.data);
  }

  // Returns 'saved', or 'conflict' when the file was changed elsewhere since the draft
  // started; saving a second time then overwrites it.
  async save(data) {
    const current = await this.#read();
    const base = localStorage.getItem(this.baseKey);
    if (current && base && !same(current, base)) {
      this.file = current;
      this.#remember(current);
      return 'conflict';
    }
    const text = `${JSON.stringify(data, null, 2)}\n`;
    const response = await fetch(this.url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
    if (!response.ok) throw new Error(`Save failed (${response.status})`);
    this.file = text;
    this.#remember(text);
    return 'saved';
  }

  async #read() {
    try {
      const response = await fetch(this.url, { cache: 'no-store' });
      return response.ok ? await response.text() : null;
    } catch {
      return null;
    }
  }

  #remember(text) {
    try {
      localStorage.setItem(this.baseKey, text);
    } catch {
      // Storage full or blocked: Save still works, only the outside-change check is lost.
    }
  }
}
