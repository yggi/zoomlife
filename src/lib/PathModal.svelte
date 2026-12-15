<script>
  import { fade } from 'svelte/transition';

  /**
   * The address as editable text.
   *
   * Edits apply LIVE, so the map is the preview — you paste a path and watch it
   * arrive rather than confirming and hoping. The clock is paused while this is
   * open, because a moving target makes an edited path mean something different
   * by the time it is applied.
   */
  let { open = false, path = '', onclose = () => {}, onapply = () => {} } = $props();

  let text = $state('');
  let status = $state('');
  let copied = $state(false);
  let seeded = false;

  $effect(() => {
    if (open && !seeded) { text = path; status = ''; seeded = true; }
    if (!open) seeded = false;
  });

  function edit(v) {
    text = v;
    const ok = onapply(v);
    status = v.trim() === '' ? '' : ok ? 'applied' : 'not a path yet';
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); copied = true; setTimeout(() => (copied = false), 1200); }
    catch { status = 'copy blocked; select and copy by hand'; }
  }
</script>

{#if open}
  <div class="scrim" onclick={onclose} role="presentation" transition:fade={{ duration: 140 }}></div>
  <section class="modal" aria-label="path">
    <header>
      <span class="ttl">path</span>
      <button class="x" onclick={onclose} aria-label="close">×</button>
    </header>
    <textarea spellcheck="false" autocapitalize="off" autocorrect="off"
              value={text} oninput={(e) => edit(e.currentTarget.value)}></textarea>
    <footer>
      <span class="st" class:bad={status === 'not a path yet'}>{status}</span>
      <button onclick={copy}>{copied ? 'copied' : 'copy'}</button>
    </footer>
  </section>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 18; background: rgba(0,0,0,.6); }
  .modal { position: fixed; z-index: 19; left: 50%; top: 50%; transform: translate(-50%, -50%);
           width: min(560px, calc(100vw - 24px));
           background: #0d0f12; border: 1px solid #26303a; border-radius: 6px;
           font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  header { display: flex; align-items: center; justify-content: space-between;
           padding: 9px 12px; border-bottom: 1px solid #1e242b; }
  .ttl { color: #7fd1c1; font-size: 10px; letter-spacing: .14em; text-transform: uppercase; }
  .x { background: none; border: none; color: #6b7580; font-size: 20px; line-height: 1;
       padding: 0 4px; cursor: pointer; }
  textarea { display: block; width: 100%; box-sizing: border-box; min-height: 92px;
             background: #0b0e11; color: #d6dae0; border: none; border-radius: 0;
             padding: 12px; font: inherit; resize: vertical; outline: none; }
  footer { display: flex; align-items: center; justify-content: space-between;
           padding: 9px 12px; border-top: 1px solid #1e242b; }
  .st { color: #566069; font-size: 11px; }
  .st.bad { color: #e6c9a4; }
  footer button { font: inherit; background: #1a1f26; color: #7fd1c1;
                  border: 1px solid #35564f; border-radius: 3px; padding: 5px 14px;
                  cursor: pointer; }
</style>
