// ── Book vault adapter ─────────────────────────────────────────
// Reads/writes a book vault — a folder of files, chosen by the user via
// the File System Access API — implementing the storage/adapter.js shape,
// modeled on course-builder's own vault-adapter.js (same write-if-changed
// caching, same folder-rename-on-retitle, same stray cleanup):
//
//   <vault-root>/
//     vault.yml                  — activeBookId
//     <book-slug>/
//       book.yml                 — id, title, author, isbn, params,
//                                  updatedAt
//       book.md                  — the one markdown document
//       attachments/             — cover images, content-addressed
//
// A factory (createBookVaultAdapter(rootHandle)) rather than a singleton
// module, so each connected vault gets its own independent folder/content
// caches, and so this is trivially unit-testable against a plain-object
// mock of the FileSystemDirectoryHandle subset used here
// (getDirectoryHandle, getFileHandle, keys, removeEntry — see
// test/book-vault-adapter.test.js).
//
// Laziness: load() reads vault.yml plus every book's book.yml only —
// markdown stays on disk (markdown: null) until loadText(id) is asked for
// one book. save() never writes book.md for a book whose text was never
// loaded, so merely opening a huge library updates no file bodies.
import { load as yamlLoad, dump as yamlDump } from 'js-yaml';

// Extension comes from the content type, never from the uploaded filename —
// same convention as the dev-server's lib/image-upload.js, which this
// mirrors so a vault-relative reference (attachments/<hash>.<ext>) means
// the same thing regardless of which backend produced it.
const IMAGE_EXTENSIONS = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
};

async function hashFile(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

function slugify(text) {
  return String(text || '').toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'book';
}

function uniqueSlug(base, taken) {
  let slug = base;
  let n = 2;
  while (taken.has(slug)) slug = `${base}-${n++}`;
  taken.add(slug);
  return slug;
}

async function readTextIfExists(dirHandle, name) {
  try {
    const fileHandle = await dirHandle.getFileHandle(name);
    return await (await fileHandle.getFile()).text();
  } catch {
    return null;
  }
}

async function getSubdirIfExists(dirHandle, name) {
  try {
    return await dirHandle.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

async function listEntryNames(dirHandle) {
  const names = [];
  for await (const name of dirHandle.keys()) names.push(name);
  return names;
}

// Removes any entry not in `expected`, so a book deleted in the app
// disappears from disk too.
async function removeStrayEntries(dirHandle, expected) {
  for (const name of await listEntryNames(dirHandle)) {
    if (!expected.has(name)) await dirHandle.removeEntry(name, { recursive: true });
  }
}

// Copies one entry, file or subdirectory, recursively, from srcParent to
// destParent under the same name. Tells file from directory by which
// accessor doesn't throw rather than a `.kind` check, so this works against
// both the real API and the plain-object test mock.
async function copyEntry(srcParent, destParent, name) {
  try {
    const fileHandle = await srcParent.getFileHandle(name);
    const file = await fileHandle.getFile();
    // Real File objects write straight through; the test mock's text files
    // come back as a plain {text()} wrapper rather than a Blob, so those
    // need unwrapping first.
    const content = file instanceof Blob ? file : await file.text();
    const destHandle = await destParent.getFileHandle(name, { create: true });
    const writable = await destHandle.createWritable();
    await writable.write(content);
    await writable.close();
  } catch {
    const srcDir = await srcParent.getDirectoryHandle(name);
    const destDir = await destParent.getDirectoryHandle(name, { create: true });
    for await (const childName of srcDir.keys()) await copyEntry(srcDir, destDir, childName);
  }
}

// The File System Access API has no native rename, so this copies the
// directory's contents to a freshly created sibling and removes the
// original — used when a book's title changes and its folder follows.
async function renameDirectory(parentDir, oldName, newName) {
  const srcDir = await parentDir.getDirectoryHandle(oldName);
  const destDir = await parentDir.getDirectoryHandle(newName, { create: true });
  for await (const childName of srcDir.keys()) await copyEntry(srcDir, destDir, childName);
  await parentDir.removeEntry(oldName, { recursive: true });
}

// FileSystemWritableFileStream writes to a swap file and only replaces the
// real one on close() — that's the atomic write, no temp-file dance needed
// here. Content is skipped entirely when unchanged since the last read or
// write this adapter instance has seen, so editing one book doesn't rewrite
// every other file's mtime on every autosave.
function makeContentCache() {
  const lastSeen = new Map();
  return {
    unchanged: (key, content) => lastSeen.get(key) === content,
    remember: (key, content) => lastSeen.set(key, content),
  };
}

async function writeIfChanged(dirHandle, filename, content, cache, cacheKey) {
  if (cache.unchanged(cacheKey, content)) return;
  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  cache.remember(cacheKey, content);
}

export function createBookVaultAdapter(rootHandle) {
  // Learned from the last load()/save() — folder *names* aren't identity,
  // so writes go back to the folder a book was actually found in rather
  // than recomputing a fresh slug on every save. The folder is only
  // renamed (via renameDirectory, above) when the title it was slugified
  // from actually changes since the last save (tracked in
  // bookSlugBasisById below), so a human's manual rename in Finder is left
  // alone until the app has its own reason to touch that folder again.
  const bookFolderById = new Map();
  const bookSlugBasisById = new Map();
  const contentCache = makeContentCache();

  function slugBasis(book) {
    return book.title || 'book';
  }

  async function loadBookMeta(bookDir, folderName) {
    const raw = await readTextIfExists(bookDir, 'book.yml');
    if (raw === null) return null;
    contentCache.remember(`book:meta:${folderName}`, raw);
    const meta = yamlLoad(raw) || {};
    if (meta.id == null) return null;
    bookFolderById.set(meta.id, folderName);
    bookSlugBasisById.set(meta.id, meta.title || 'book');
    return {
      id: meta.id,
      title: meta.title || '',
      author: meta.author || '',
      isbn: meta.isbn || '',
      copyrightInfo: meta.copyrightInfo ?? null,
      params: meta.params || {},
      updatedAt: meta.updatedAt || null,
      // Text stays on disk until loadText() is asked — see above.
      markdown: null,
    };
  }

  async function load() {
    const raw = await readTextIfExists(rootHandle, 'vault.yml');
    const vaultMeta = raw ? (yamlLoad(raw) || {}) : {};
    if (raw !== null) contentCache.remember('vault:meta', raw);

    const books = [];
    for (const name of await listEntryNames(rootHandle)) {
      const bookDir = await getSubdirIfExists(rootHandle, name);
      const book = bookDir && await loadBookMeta(bookDir, name);
      if (book) books.push(book);
    }

    if (books.length === 0) return null;

    const nextBookId = Math.max(0, ...books.map(book => book.id || 0)) + 1;

    return {
      books,
      activeBookId: vaultMeta.activeBookId ?? books[0]?.id ?? null,
      nextBookId,
      profile: vaultMeta.profile || {},
    };
  }

  // Optional loadText capability (see storage/adapter.js): reads one
  // book's markdown on demand. Remembered in the content cache, so a later
  // save() with unchanged text skips the file — loading never marks
  // anything dirty.
  async function loadText(id) {
    const folderName = bookFolderById.get(id);
    if (!folderName) throw new Error(`Book ${id} is not in this vault.`);
    const bookDir = await rootHandle.getDirectoryHandle(folderName);
    const text = await readTextIfExists(bookDir, 'book.md');
    const markdown = text ?? '';
    contentCache.remember(`book:text:${id}`, markdown);
    return markdown;
  }

  async function saveBook(book) {
    let folderName = bookFolderById.get(book.id);
    if (!folderName) {
      const taken = new Set(await listEntryNames(rootHandle));
      folderName = uniqueSlug(slugify(slugBasis(book)), taken);
      bookFolderById.set(book.id, folderName);
    } else if (slugBasis(book) !== bookSlugBasisById.get(book.id)) {
      const taken = new Set(await listEntryNames(rootHandle));
      taken.delete(folderName);
      const desiredSlug = uniqueSlug(slugify(slugBasis(book)), taken);
      if (desiredSlug !== folderName) {
        await renameDirectory(rootHandle, folderName, desiredSlug);
        folderName = desiredSlug;
        bookFolderById.set(book.id, folderName);
      }
    }
    bookSlugBasisById.set(book.id, slugBasis(book));

    const bookDir = await rootHandle.getDirectoryHandle(folderName, { create: true });
    // No copyrightInfo: the template went shared (profile) — old per-book
    // values are still read in loadBookMeta for the one-time migration,
    // then fade out as saves rewrite book.yml.
    const meta = { id: book.id, title: book.title, author: book.author, isbn: book.isbn, params: book.params, updatedAt: book.updatedAt };
    await writeIfChanged(bookDir, 'book.yml', yamlDump(meta, { lineWidth: -1 }), contentCache, `book:meta:${folderName}`);
    // Unloaded text (never read this session) stays untouched on disk —
    // writing '' over it would destroy the book.
    if (book.markdown !== null && book.markdown !== undefined) {
      await writeIfChanged(bookDir, 'book.md', book.markdown, contentCache, `book:text:${book.id}`);
    }

    return folderName;
  }

  async function save(state) {
    // vault.yml is a root-level entry alongside the book folders —
    // removeStrayEntries below has to know it's wanted too, or it deletes
    // it as stray on every save after the first.
    const rootEntries = new Set(['vault.yml']);

    for (const book of state.books) rootEntries.add(await saveBook(book));
    await removeStrayEntries(rootHandle, rootEntries);

    const vaultMeta = { activeBookId: state.activeBookId, profile: state.profile || {} };
    await writeIfChanged(rootHandle, 'vault.yml', yamlDump(vaultMeta, { lineWidth: -1 }), contentCache, 'vault:meta');
  }

  function describe() {
    return { label: rootHandle.name || 'chosen folder' };
  }

  // Optional capability — book-builder.js's resolveImageSrc()/uploadImage()
  // check for this before falling back to the dev-server upload path, so a
  // backend without it (local-adapter.js) just keeps working as before.
  // Images are content-addressed the same way the dev server's
  // lib/image-upload.js already does, and each vault-relative reference
  // resolves to a cached object URL — revoked never, which is fine for one
  // page session's worth of images. No per-book stray cleanup exists to
  // threaten the attachments/ dir (only whole-book folders are ever
  // removed), and renames carry it along via copyEntry's recursion.
  const resolvedUrls = new Map();

  async function getAttachmentsDir(bookId) {
    const folderName = bookFolderById.get(bookId);
    if (!folderName) throw new Error('This book has not been saved to the vault yet.');
    const bookDir = await rootHandle.getDirectoryHandle(folderName, { create: true });
    return bookDir.getDirectoryHandle('attachments', { create: true });
  }

  const attachments = {
    async save(bookId, file) {
      const extension = IMAGE_EXTENSIONS[file.type];
      if (!extension) throw new Error('Only PNG, JPEG, WebP, GIF and SVG are accepted.');

      const filename = `${await hashFile(file)}.${extension}`;
      const dir = await getAttachmentsDir(bookId);
      const fileHandle = await dir.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(file);
      await writable.close();

      return { src: `attachments/${filename}` };
    },

    async resolve(bookId, reference) {
      if (resolvedUrls.has(reference)) return resolvedUrls.get(reference);

      const dir = await getAttachmentsDir(bookId);
      const filename = reference.slice('attachments/'.length);
      const fileHandle = await dir.getFileHandle(filename);
      const url = URL.createObjectURL(await fileHandle.getFile());
      resolvedUrls.set(reference, url);
      return url;
    },
  };

  return { load, save, describe, loadText, attachments };
}
