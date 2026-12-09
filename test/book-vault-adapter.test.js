import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBookVaultAdapter } from '../src/book-builder/js/storage/vault-adapter.js';

// Plain-object mock of the FileSystemDirectoryHandle subset the adapter
// uses (getDirectoryHandle, getFileHandle, keys, removeEntry) — same idea
// as course-builder's own vault-adapter testability contract.
function makeDir(name = '') {
  const files = new Map();
  const dirs = new Map();
  const node = {
    name,
    files,
    dirs,
    async getFileHandle(n, opts) {
      if (!files.has(n)) {
        if (!opts?.create) throw new Error(`file not found: ${n}`);
        files.set(n, { content: '', writes: 0 });
      }
      const entry = files.get(n);
      return {
        // Real getFile() hands back a Blob (binary images round-trip as
        // Blobs); the mock's text files keep their plain {text()} wrapper.
        async getFile() { return entry.content instanceof Blob ? entry.content : { text: async () => entry.content }; },
        async createWritable() {
          return {
            async write(c) { entry.content = c instanceof Blob ? c : String(c); entry.writes++; },
            async close() {},
          };
        },
      };
    },
    async getDirectoryHandle(n, opts) {
      if (!dirs.has(n)) {
        if (!opts?.create) throw new Error(`dir not found: ${n}`);
        dirs.set(n, makeDir(n));
      }
      return dirs.get(n);
    },
    async *keys() {
      yield* files.keys();
      yield* dirs.keys();
    },
    async removeEntry(n) {
      if (files.has(n)) files.delete(n);
      else if (dirs.has(n)) dirs.delete(n);
      else throw new Error(`entry not found: ${n}`);
    },
  };
  return node;
}

function writeCount(root) {
  let n = 0;
  const walk = dir => {
    for (const f of dir.files.values()) n += f.writes;
    for (const d of dir.dirs.values()) walk(d);
  };
  walk(root);
  return n;
}

const params = { pageWidth: 80, pageHeight: 160, gridSize: 4 };

function state(books, activeBookId) {
  return { books, activeBookId, nextBookId: 99 };
}

describe('book vault adapter', () => {
  it('saves one folder per book plus vault.yml', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([
      { id: 1, title: 'First Book', params, updatedAt: 't1', markdown: '# Hello' },
      { id: 2, title: '', params, updatedAt: 't2', markdown: '' },
    ], 1));

    assert.ok(root.files.has('vault.yml'));
    assert.ok(root.dirs.has('first-book'));
    assert.ok(root.dirs.has('book'));
    assert.equal(root.dirs.get('first-book').files.get('book.md').content, '# Hello');
    assert.match(root.dirs.get('first-book').files.get('book.yml').content, /First Book/);
  });

  it('loads metadata only, then text on demand', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    await writer.save(state([
      { id: 1, title: 'First Book', params, updatedAt: 't1', markdown: '# Hello' },
    ], 1));

    const reader = createBookVaultAdapter(root);
    const loaded = await reader.load();
    assert.equal(loaded.books.length, 1);
    assert.equal(loaded.books[0].title, 'First Book');
    assert.equal(loaded.books[0].markdown, null);
    assert.equal(loaded.activeBookId, 1);
    assert.equal(loaded.nextBookId, 2);
    assert.equal(await reader.loadText(1), '# Hello');
  });

  it('returns null for an empty folder', async () => {
    const adapter = createBookVaultAdapter(makeDir('empty'));
    assert.equal(await adapter.load(), null);
  });

  it('second identical save writes nothing', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    const books = [{ id: 1, title: 'First Book', params, updatedAt: 't1', markdown: '# Hello' }];
    await adapter.save(state(books, 1));
    const before = writeCount(root);
    await adapter.save(state(books, 1));
    assert.equal(writeCount(root), before);
  });

  it('retitling renames the folder and drops the old one', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([{ id: 1, title: 'First Book', params, updatedAt: 't1', markdown: '# Hello' }], 1));
    await adapter.save(state([{ id: 1, title: 'Renamed Book', params, updatedAt: 't2', markdown: '# Hello' }], 1));
    assert.ok(root.dirs.has('renamed-book'));
    assert.ok(!root.dirs.has('first-book'));
    assert.equal(root.dirs.get('renamed-book').files.get('book.md').content, '# Hello');
  });

  it('removing a book from state removes its folder', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([
      { id: 1, title: 'Keep', params, updatedAt: 't1', markdown: 'a' },
      { id: 2, title: 'Drop', params, updatedAt: 't2', markdown: 'b' },
    ], 1));
    await adapter.save(state([{ id: 1, title: 'Keep', params, updatedAt: 't1', markdown: 'a' }], 1));
    assert.ok(root.dirs.has('keep'));
    assert.ok(!root.dirs.has('drop'));
  });

  it('never writes book.md for unloaded text', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    await writer.save(state([{ id: 1, title: 'Big', author: 'A. Uthor', isbn: '978-1', copyrightInfo: '© Me', params, updatedAt: 't1', markdown: '# lots of text' }], 1));

    // Fresh adapter: load() leaves markdown null; saving that state back
    // must not touch the on-disk text.
    const reader = createBookVaultAdapter(root);
    const loaded = await reader.load();
    assert.equal(loaded.books[0].markdown, null);
    const before = writeCount(root);
    await reader.save(loaded);
    assert.equal(writeCount(root), before);
    assert.equal(root.dirs.get('big').files.get('book.md').content, '# lots of text');
  });

  it('round-trips author through book.yml', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    await writer.save(state([{ id: 1, title: 'T', author: 'A. Uthor', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    const loaded = await createBookVaultAdapter(root).load();
    assert.equal(loaded.books[0].author, 'A. Uthor');
  });

  it('treats a missing author as blank (pre-author vaults)', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    await writer.save(state([{ id: 1, title: 'T', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    const loaded = await createBookVaultAdapter(root).load();
    assert.equal(loaded.books[0].author, '');
  });

  it('round-trips isbn and profile (incl. copyright template)', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    const books = [{ id: 1, title: 'T', author: 'A', isbn: '978-1', params, updatedAt: 't1', markdown: '# Hi' }];
    const profile = { editorName: 'E', city: 'C', country: 'N', typeface: 'F', copyrightInfo: '© Me' };
    await writer.save({ books, activeBookId: 1, nextBookId: 99, profile });
    const loaded = await createBookVaultAdapter(root).load();
    assert.equal(loaded.books[0].isbn, '978-1');
    assert.deepEqual(loaded.profile, profile);
  });

  it('still reads a legacy per-book copyrightInfo for migration', async () => {
    const root = makeDir('vault');
    const writer = createBookVaultAdapter(root);
    await writer.save(state([{ id: 1, title: 'T', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    // Simulate a pre-move book.yml carrying its own template.
    const dir = root.dirs.get('t');
    const yml = dir.files.get('book.yml');
    yml.content = yml.content.replace('params:', 'copyrightInfo: "© Legacy"\nparams:');
    const loaded = await createBookVaultAdapter(root).load();
    assert.equal(loaded.books[0].copyrightInfo, '© Legacy');
  });

  it('attachments.save stores content-addressed files under the book', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([{ id: 1, title: 'Big', author: 'A', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    const png = new Blob(['fake-png-bytes'], { type: 'image/png' });

    const first = await adapter.attachments.save(1, png);
    assert.match(first.src, /^attachments\/[0-9a-f]{12}\.png$/);
    // Same bytes, same reference — no near-duplicates.
    const second = await adapter.attachments.save(1, new Blob(['fake-png-bytes'], { type: 'image/png' }));
    assert.equal(second.src, first.src);
    const stored = root.dirs.get('big').dirs.get('attachments').files.get(first.src.slice('attachments/'.length));
    assert.equal(await stored.content.text(), 'fake-png-bytes');

    await assert.rejects(
      adapter.attachments.save(1, new Blob(['x'], { type: 'text/plain' })),
      /Only PNG, JPEG, WebP, GIF and SVG/
    );
  });

  it('attachments.resolve hands back a blob URL', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([{ id: 1, title: 'Big', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    const { src } = await adapter.attachments.save(1, new Blob(['bytes'], { type: 'image/jpeg' }));
    const url = await adapter.attachments.resolve(1, src);
    assert.ok(url.startsWith('blob:'));
    // Cached: same reference, same URL, no re-read.
    assert.equal(await adapter.attachments.resolve(1, src), url);
  });

  it('saves and retitles keep a book\'s attachments', async () => {
    const root = makeDir('vault');
    const adapter = createBookVaultAdapter(root);
    await adapter.save(state([{ id: 1, title: 'Big', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    const { src } = await adapter.attachments.save(1, new Blob(['bytes'], { type: 'image/png' }));

    // A plain re-save must not clean the attachments/ dir away.
    await adapter.save(state([{ id: 1, title: 'Big', params, updatedAt: 't1', markdown: '# Hi' }], 1));
    assert.ok(root.dirs.get('big').dirs.has('attachments'));

    // A retitle moves the whole folder, attachments included.
    await adapter.save(state([{ id: 1, title: 'Bigger', params, updatedAt: 't2', markdown: '# Hi' }], 1));
    assert.ok(!root.dirs.has('big'));
    const moved = root.dirs.get('bigger').dirs.get('attachments').files.get(src.slice('attachments/'.length));
    assert.equal(await moved.content.text(), 'bytes');
  });

  it('loadText of a missing book.md resolves blank, not throw', async () => {
    const root = makeDir('vault');
    const bookDir = await root.getDirectoryHandle('lonely', { create: true });
    const fh = await bookDir.getFileHandle('book.yml', { create: true });
    const w = await fh.createWritable();
    await w.write('id: 7\ntitle: Lonely\nparams: {}\n');
    await w.close();
    const adapter = createBookVaultAdapter(root);
    const loaded = await adapter.load();
    assert.equal(loaded.books.length, 1);
    assert.equal(await adapter.loadText(7), '');
  });
});
