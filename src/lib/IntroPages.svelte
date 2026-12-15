<script>
  import { parse, pageLinks } from './markdown.js';
  import LifeWidget from './LifeWidget.svelte';

  // The pages, with no chrome of their own: whatever hosts them decides how
  // they are framed. Extracted from the old modal so the help pill can hold
  // exactly the same content.
  let { onnavigate = () => {} } = $props();

  // Pages are markdown files, inlined at build time. Ordering comes from the
  // filename prefix, and the title is the first heading — so adding a page is
  // dropping a file in, with no register to keep in step.
  const files = import.meta.glob('../intro/*.md', { query: '?raw', import: 'default', eager: true });
  const pages = Object.keys(files).sort().map((path) => {
    const blocks = parse(files[path]);
    const head = blocks.find((b) => b.type === 'h' && b.level === 1);
    const title = head ? head.inline.map((n) => n.text).join('') : path;
    return { path, title, blocks, links: pageLinks(blocks) };
  });

  let at = $state(0);
  const page = $derived(pages[Math.min(at, pages.length - 1)]);

  function goto(title) {
    const i = pages.findIndex((p) => p.title.toLowerCase() === String(title).toLowerCase());
    if (i >= 0) at = i;
  }
  function key(e) {
    if (e.key === 'ArrowRight' && at < pages.length - 1) at++;
    if (e.key === 'ArrowLeft' && at > 0) at--;
  }
</script>

<svelte:window onkeydown={key} />

<section class="pages" aria-label="introduction">
  <header>
    <nav class="dots">
      {#each pages as p, i}
        <button class:now={i === at} onclick={() => (at = i)} title={p.title}
                aria-label={p.title}></button>
      {/each}
    </nav>
    <span class="who">{page.title}</span>
  </header>

  <article>
      {#key at}
        {#each page.blocks as b}
          {#if b.type === 'h'}
            {#if b.level === 1}<h1>{#each b.inline as n}{n.text}{/each}</h1>
            {:else if b.level === 2}<h2>{#each b.inline as n}{n.text}{/each}</h2>
            {:else}<h3>{#each b.inline as n}{n.text}{/each}</h3>{/if}
          {:else if b.type === 'p'}
            <p>{#each b.inline as n}
              {#if n.t === 'strong'}<strong>{n.text}</strong>
              {:else if n.t === 'em'}<em>{n.text}</em>
              {:else if n.t === 'code'}<code>{n.text}</code>
              {:else if n.t === 'page'}<button class="pagelink" onclick={() => goto(n.page)}>{n.text}</button>
              {:else if n.t === 'link'}<a href={n.href} target="_blank" rel="noreferrer">{n.text}</a>
              {:else}{n.text}{/if}
            {/each}</p>
          {:else if b.type === 'ul'}
            <ul>{#each b.items as it}<li>{#each it as n}
              {#if n.t === 'strong'}<strong>{n.text}</strong>
              {:else if n.t === 'em'}<em>{n.text}</em>
              {:else if n.t === 'code'}<code>{n.text}</code>
              {:else if n.t === 'page'}<button class="pagelink" onclick={() => goto(n.page)}>{n.text}</button>
              {:else if n.t === 'link'}<a href={n.href} target="_blank" rel="noreferrer">{n.text}</a>
              {:else}{n.text}{/if}
            {/each}</li>{/each}</ul>
          {:else if b.type === 'quote'}
            <blockquote>{b.lines.join(' ')}</blockquote>
          {:else if b.type === 'life'}
            <LifeWidget info={b.info} body={b.body} />
          {/if}
        {/each}
      {/key}
  </article>

  <footer>
    <button onclick={() => at--} disabled={at === 0}>back</button>
    <span>{at + 1} / {pages.length}</span>
    <button class="primary" onclick={() => at++} disabled={at === pages.length - 1}>next</button>
  </footer>
</section>

<style>
  .pages { display: flex; flex-direction: column; width: 100%; min-height: 0; }
  .who { font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: #566069; }

  header { display: flex; align-items: center; gap: 10px; padding: 10px 12px;
           border-bottom: 1px solid #1e242b; }
  .dots { display: flex; gap: 5px; flex: 1; flex-wrap: wrap; }
  .dots button { width: 9px; height: 9px; padding: 0; border-radius: 50%;
                 background: #232b33; border: none; cursor: pointer; }
  .dots button.now { background: #7fd1c1; }

  article { flex: 1; overflow-y: auto; padding: 4px 18px 18px;
            -webkit-overflow-scrolling: touch; }
  h1 { font-size: 15px; letter-spacing: .1em; text-transform: uppercase; color: #7fd1c1;
       margin: 14px 0 10px; }
  h2 { font-size: 13px; color: #d6dae0; margin: 18px 0 6px; }
  h3 { font-size: 12px; color: #9aa4b0; margin: 14px 0 4px; }
  p, li { color: #b6c0ca; line-height: 1.65; font-size: 13px; }
  ul { padding-left: 18px; }
  blockquote { margin: 16px 0; padding: 8px 14px; border-left: 2px solid #35564f;
               color: #7fd1c1; font-size: 13px; }
  code { background: #161c22; padding: 1px 5px; border-radius: 3px; color: #e6c9a4; }
  a { color: #7fd1c1; }
  .pagelink { background: none; border: none; padding: 0; font: inherit; cursor: pointer;
              color: #7fd1c1; border-bottom: 1px dotted #35564f; }

  footer { display: flex; align-items: center; gap: 10px; padding: 10px 14px;
           border-top: 1px solid #1e242b; }
  footer button { font: inherit; background: #1a1f26; color: #d6dae0; border: 1px solid #2b333c;
                  border-radius: 3px; padding: 6px 16px; cursor: pointer; }
  footer button.primary { color: #7fd1c1; border-color: #35564f; margin-left: auto; }
  footer button:disabled { opacity: .35; cursor: default; }
  footer span { color: #4d5560; font-size: 11px; }
</style>
