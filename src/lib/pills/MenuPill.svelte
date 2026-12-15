<script>
  import Pill from '../Pill.svelte';
  import IntroPages from '../IntroPages.svelte';
  import Slider from '../Slider.svelte';
  import { humanTime } from '../format.js';

  /**
   * Everything you consult rather than watch: the introduction, the rendering
   * controls, and what the machine is doing.
   *
   * Three actions, each opening its own section and closing the others — so the
   * pill is one row wide whatever is behind it, and there is never a question
   * of which of three boxes you are looking at. Ephemeral: a glance, then gone.
   */
  let {
    open = $bindable(false), busy = false, P = 2048,
    info = {}, log = [], uptime = 0,
    zoom = 0, onzoom = () => {},
    target = $bindable(1), soft = $bindable(0), detailIn = $bindable(2),
    detailFull = $bindable(10), selSize = $bindable(30),
    speed = $bindable(0.01), boost = $bindable(5),
  } = $props();

  let which = $state('help');

  /** Pick a section; picking the open one closes the box. */
  function pick(name) {
    if (open && which === name) { open = false; return; }
    which = name; open = true;
  }

  const dials = $derived([
    ['zoom', zoom, 0, 0.9995, 0.0005, () => 'x' + Math.pow(P, zoom).toFixed(0),
      (v) => onzoom(v - zoom), busy],
    ['bright', target, 0.05, 1.5, 0.01, (v) => v.toFixed(2), (v) => (target = v), false],
    ['soft', soft, 0, 1, 0.01, (v) => v.toFixed(2), (v) => (soft = v), false],
    ['detail in', detailIn, 2, 200, 1, (v) => v + 'px', (v) => (detailIn = v), false],
    ['detail full', detailFull, 8, 600, 4, (v) => v + 'px', (v) => (detailFull = v), false],
    ['selection', selSize, 10, 120, 2, (v) => v + 'px', (v) => (selSize = v), false],
    ['speed base', speed, 0.001, 0.05, 0.001, (v) => (v * 100).toFixed(1) + '%',
      (v) => (speed = v), false],
    ['boost', boost, 1, 8, 0.1, (v) => 'x' + v.toFixed(1), (v) => (boost = v), false],
  ]);

  const act = (name, icon, title) => ({
    t: 'action', id: name, anchor: true, icon, title,
    active: open && which === name, on: () => pick(name),
  });
  const items = $derived([
    act('help', 'help', 'introduction'),
    act('options', 'cog', 'options'),
    act('engine', 'engine', 'engine'),
  ]);

  const box = $derived(which === 'help'
    ? 'width: min(680px, calc(100vw - 24px)); max-height: min(72vh, 720px);'
    : 'width: min(330px, calc(100vw - 24px)); max-height: min(72vh, 620px);');
</script>

<Pill expand="up" bind:open label={which} {items} details={section} detailsStyle={box} />

{#snippet section()}
  {#if which === 'help'}
    <IntroPages />
  {:else if which === 'options'}
    <div class="pad">
      {#each dials as [label, value, min, max, step, format, oninput, off]}
        <Slider {label} {value} {min} {max} {step} {format} {oninput} disabled={off} />
      {/each}
    </div>
  {:else}
    <div class="pad eng">
      <dl>
        <dt>board</dt><dd>{info.side ?? '—'} x {info.side ?? '—'}</dd>
        <dt>period</dt><dd>{info.period ?? '—'}</dd>
        <dt>nodes</dt><dd>{info.nodes ?? '—'}</dd>
        <dt>alive</dt><dd>{info.pop ?? '—'}</dd>
        <dt>running</dt><dd>{humanTime(uptime)}</dd>
      </dl>
      {#if log.length}
        <ol class="log">{#each log.slice(-8) as line}<li>{line}</li>{/each}</ol>
      {/if}
    </div>
  {/if}
{/snippet}

<style>
  .pad { padding: 10px 12px; width: 100%; box-sizing: border-box;
         font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .eng dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 0; }
  .eng dt { color: #4d5560; }
  .eng dd { margin: 0; color: #9aa4b0; text-align: right;
            font-variant-numeric: tabular-nums; }
  .log { list-style: none; margin: 9px 0 0; padding: 8px 0 0;
         border-top: 1px solid #1e242b; color: #566069; }
  .log li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
