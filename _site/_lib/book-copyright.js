// ── Book copyright page ──────────────────────────────────────────
// The per-book "Copyright information" field defaults to the template
// below and is rendered onto the copyright leaf with its [bracketed]
// placeholders replaced. Brackets stay as-is in the stored field — only
// the rendered page substitutes values. Pure, DOM-free, shared browser +
// Node like the other _lib modules.

export const COPYRIGHT_DEFAULT = `[Book Title]
by [Author Name]
Edited for reproduction by [Editor Name]

First published in this edition [Year] by
Pockit, [City], [Country]
www.pockit.works

This edition copyright © [Year] Pockit. All rights reserved.

The text of this work is in the public domain. The typographical arrangement, cover design, and any introductory or summary notes are © Pockit [Year].

No part of this edition may be reproduced, stored, or transmitted in any form without written permission from the publisher, except for brief quotations in reviews, or as permitted by law. The original text is in the public domain and may be freely reused from its source.

Based on the public domain text of [Title]. Text prepared from a public domain digital edition.

Spelling and punctuation have been lightly modernised where appropriate.

A catalogue record for this book is available from the
National Library of New Zealand.

ISBN: [number]

Typeset in [Typeface]. Printed in [Country].`;

// values: { title, author, editor, year, city, isbn, typeface, country }.
// Keys run longest-first so [Book Title] wins over [Title]. Known keys
// with missing values resolve blank (never leak brackets onto the page);
// unknown [Keys] pass through untouched.
const PLACEHOLDERS = [
  ['Book Title', 'title'],
  ['Author Name', 'author'],
  ['Editor Name', 'editor'],
  ['Typeface', 'typeface'],
  ['Country', 'country'],
  ['Title', 'title'],
  ['Year', 'year'],
  ['City', 'city'],
  ['number', 'isbn'],
];

export function resolveCopyrightInfo(template, values = {}) {
  let out = String(template ?? '');
  const keys = [...PLACEHOLDERS].sort((a, b) => b[0].length - a[0].length);
  for (const [token, field] of keys) {
    out = out.split(`[${token}]`).join(values[field] ?? '');
  }
  return out;
}
