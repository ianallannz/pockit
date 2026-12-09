import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COPYRIGHT_DEFAULT, resolveCopyrightInfo } from '../src/_lib/book-copyright.js';

const VALUES = {
  title: 'Moby Dick',
  author: 'Herman Melville',
  editor: 'I. Allan',
  year: '2026',
  city: 'Wellington',
  isbn: '978-1-2-3',
  typeface: 'Source Serif',
  country: 'Aotearoa',
};

describe('resolveCopyrightInfo', () => {
  it('replaces every placeholder in the default template', () => {
    const out = resolveCopyrightInfo(COPYRIGHT_DEFAULT, VALUES);
    assert.ok(!out.includes('['), 'no brackets leak onto the page');
    assert.ok(out.includes('Moby Dick\nby Herman Melville'));
    assert.ok(out.includes('Edited for reproduction by I. Allan'));
    assert.ok(out.includes('First published in this edition 2026 by\nPockit, Wellington, Aotearoa'));
    assert.ok(out.includes('Based on the public domain text of Moby Dick.'));
    assert.ok(out.includes('ISBN: 978-1-2-3'));
    assert.ok(out.includes('Typeset in Source Serif. Printed in Aotearoa.'));
  });

  it('prefers [Book Title] over [Title]', () => {
    assert.equal(resolveCopyrightInfo('[Book Title] / [Title]', { title: 'T' }), 'T / T');
  });

  it('blanks missing values but keeps unknown keys', () => {
    assert.equal(resolveCopyrightInfo('by [Author Name] ([Foo])', {}), 'by  ([Foo])');
  });

  it('tolerates empty input', () => {
    assert.equal(resolveCopyrightInfo('', VALUES), '');
    assert.equal(resolveCopyrightInfo(null, VALUES), '');
  });
});
