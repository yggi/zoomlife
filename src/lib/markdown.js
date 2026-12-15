/**
 * markdown.js — a deliberately small subset, for the introduction pages.
 *
 * Produces a TOKEN TREE, not an HTML string. Two reasons: nothing has to be
 * escaped on the way out, and a `life` fence can become a real component rather
 * than a placeholder that something later has to find and replace.
 *
 * Supported, and nothing else:
 *
 *   # ## ###        headings
 *   paragraphs      blank-line separated
 *   - item          unordered lists
 *   > quote         blockquote
 *   ```life ...```  a running Game of Life example
 *   **bold**  *italic*  `code`
 *   [[Page]] or [[Page|words]]      link to another intro page
 *   [words](https://…)              external link
 *
 * Anything unrecognised is left as literal text, so a mistake in the prose
 * shows up as odd wording rather than a blank page.
 */

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/;

/** Split a line into inline tokens. */
export function inline(text) {
  const out = [];
  for (const part of String(text).split(INLINE)) {
    if (!part) continue;
    let m;
    if ((m = part.match(/^\*\*([^*]+)\*\*$/))) out.push({ t: 'strong', text: m[1] });
    else if ((m = part.match(/^\*([^*]+)\*$/))) out.push({ t: 'em', text: m[1] });
    else if ((m = part.match(/^`([^`]+)`$/))) out.push({ t: 'code', text: m[1] });
    else if ((m = part.match(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/)))
      out.push({ t: 'page', page: m[1].trim(), text: (m[2] || m[1]).trim() });
    else if ((m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)))
      out.push({ t: 'link', href: m[2], text: m[1] });
    else out.push({ t: 'text', text: part });
  }
  return out;
}

/** Parse a page into blocks. */
export function parse(src) {
  const lines = String(src).replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let para = [], list = null, quote = null;

  const flush = () => {
    if (para.length) { blocks.push({ type: 'p', inline: inline(para.join(' ')) }); para = []; }
    if (list) { blocks.push(list); list = null; }
    if (quote) { blocks.push(quote); quote = null; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();

    if (t.startsWith('```')) {
      flush();
      const info = t.slice(3).trim();
      const body = [];
      while (++i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i]);
      blocks.push({ type: 'life', info, body: body.join('\n') });
      continue;
    }
    if (!t) { flush(); continue; }

    let m;
    if ((m = t.match(/^(#{1,3})\s+(.*)$/))) {
      flush();
      blocks.push({ type: 'h', level: m[1].length, inline: inline(m[2]) });
      continue;
    }
    if ((m = t.match(/^[-*]\s+(.*)$/))) {
      if (para.length) flush();
      list ||= { type: 'ul', items: [] };
      list.items.push(inline(m[1]));
      continue;
    }
    if ((m = t.match(/^>\s?(.*)$/))) {
      if (para.length) flush();
      quote ||= { type: 'quote', lines: [] };
      quote.lines.push(m[1]);
      continue;
    }
    if (list || quote) flush();
    para.push(t);
  }
  flush();
  return blocks;
}

/** Every intro page this page links to, for checking the graph. */
export function pageLinks(blocks) {
  const out = new Set();
  const walk = (inl) => { for (const n of inl || []) if (n.t === 'page') out.add(n.page); };
  for (const b of blocks) {
    walk(b.inline);
    for (const it of b.items || []) walk(it);
  }
  return [...out];
}
