import { describe, it, expect } from 'vitest';
import { parse, inline, pageLinks } from '../src/lib/markdown.js';

describe('the markdown subset', () => {
  it('splits inline spans and leaves the rest as text', () => {
    const r = inline('a **b** and *c* and `d` end');
    expect(r.map((n) => n.t)).toEqual(['text', 'strong', 'text', 'em', 'text', 'code', 'text']);
    expect(r[1].text).toBe('b');
  });

  it('handles both link forms', () => {
    expect(inline('see [[Movement]]')[1]).toEqual({ t: 'page', page: 'Movement', text: 'Movement' });
    expect(inline('see [[Movement|gliders]]')[1])
      .toEqual({ t: 'page', page: 'Movement', text: 'gliders' });
    expect(inline('see [LifeWiki](https://conwaylife.com)')[1])
      .toEqual({ t: 'link', href: 'https://conwaylife.com', text: 'LifeWiki' });
  });

  it('leaves unrecognised markup as literal text rather than failing', () => {
    // A mistake in prose should read oddly, not blank the page.
    const r = inline('an ** unclosed and [broken](');
    expect(r.every((n) => n.t === 'text')).toBe(true);
    expect(r.map((n) => n.text).join('')).toBe('an ** unclosed and [broken](');
  });

  it('parses headings, paragraphs, lists and quotes', () => {
    const b = parse('# Title\n\npara one\ncontinued\n\n- a\n- b\n\n> quoted\n');
    expect(b.map((x) => x.type)).toEqual(['h', 'p', 'ul', 'quote']);
    expect(b[0].level).toBe(1);
    expect(b[1].inline[0].text).toBe('para one continued');
    expect(b[2].items.length).toBe(2);
  });

  it('captures a life fence with its info string and body verbatim', () => {
    const b = parse('text\n\n```life speed=8 wrap\n.O.\n..O\nOOO\n```\n\nafter');
    const life = b.find((x) => x.type === 'life');
    expect(life.info).toBe('life speed=8 wrap');
    expect(life.body).toBe('.O.\n..O\nOOO');       // no reflowing, no trimming
    expect(b[b.length - 1].inline[0].text).toBe('after');
  });

  it('reports the pages a page links to', () => {
    const b = parse('see [[Oscillation]] and [[Movement|gliders]]\n\n- also [[Logic]]');
    expect(pageLinks(b).sort()).toEqual(['Logic', 'Movement', 'Oscillation']);
  });

  it('produces tokens, never HTML strings', () => {
    // Nothing downstream has to escape anything, and a life fence can become a
    // real component instead of a placeholder to be found and swapped later.
    const b = parse('# <script>alert(1)</script>');
    expect(b[0].inline[0].text).toBe('<script>alert(1)</script>');
    expect(JSON.stringify(b)).not.toMatch(/<h1>|<p>/);
  });
});
