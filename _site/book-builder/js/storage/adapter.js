// ── Book storage adapter ─────────────────────────────────────
// The shape every book storage backend implements — documentation only
// (plain JS, nothing to enforce it at runtime), mirroring
// course-builder/js/storage/storage-adapter.js so the two builders stay
// conceptually aligned. book-builder.js's load()/save() never need to
// know which backend is live.
//
//   async load()      → State | null   — State is exactly the shape
//                                         local-adapter.js's save()
//                                         already writes: { books,
//                                         activeBookId, nextBookId,
//                                         profile }. null means "nothing
//                                         saved yet", not "empty state".
//                                         Each book is { id, title, author,
//                                         isbn, params, updatedAt,
//                                         markdown }, where markdown is a
//                                         string when loaded and null when
//                                         a backend is holding the text
//                                         back for on-demand loading (see
//                                         loadText below) — never
//                                         undefined, so `?? ''` is the
//                                         only normalization callers need.
//   async save(state) → void           — idempotent full-snapshot write;
//                                         the adapter diffs internally if
//                                         that matters for its backend
//                                         (see the vault adapter's
//                                         write-if-changed cache).
//   describe()        → { label }      — for the sidebar storage status
//                                         line ("in this browser" vs the
//                                         vault folder's name).
//
// Optional capability — present only on backends that load book text
// lazily (feature-detected via `activeAdapter.loadText`, same idea as
// course-builder's own attachments/avatar capabilities):
//
//   async loadText(id) → string         — reads one book's markdown on
//                                         demand. book-builder.js calls
//                                         this when switching to (or
//                                         starting up on) a book whose
//                                         markdown is still null, then
//                                         keeps the text in memory —
//                                         switching back needs no re-read.
