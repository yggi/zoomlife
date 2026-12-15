<script>
  import Pill from '../Pill.svelte';
  import { levelLabel } from '../format.js';
  import Icon from '../Icon.svelte';

  /**
   * What is selected, anchored by the compass that points at it — the needle and
   * the readings are one object rather than a card floating beside one.
   */
  let {
    open = $bindable(false), shown, order,
    compass = null, rel = null, chain = [], marks = null, rootLevel = 0,
    onclear = () => {},
  } = $props();

  const items = $derived([
    { t: 'node', anchor: true, tight: true, node: needle },
    { t: 'readout', id: 'dist', name: 'distance', w: 2,
      label: compass && compass.mode === 'bearing' ? 'away' : 'selection',
      value: !compass ? '—'
           : compass.mode === 'here' ? 'HERE'
           : compass.mode === 'inside' ? `IN ${rel ? rel.up : 0}`
           : compass.label },
    { t: 'action', id: 'clear', name: 'clear', w: 1, icon: 'close',
      title: 'deselect', on: onclear },
    { t: 'caret' },
  ]);
</script>

<Pill expand="up" bind:open label="selection" persistent {shown} {order} {items}
      details={detail} />

{#snippet needle()}
  <span class="ico" class:on={compass && compass.mode !== 'bearing'}>
    <Icon size={19}
          name={!compass ? 'bearing' : compass.mode === 'here' ? 'here'
                : compass.mode === 'inside' ? 'inside' : 'bearing'}
          spin={compass && compass.mode === 'bearing' ? compass.angle : 0} />
  </span>
{/snippet}

{#snippet detail()}
  <div class="box">
    <dl>
      <dt>at</dt><dd>{chain.length
        ? `${chain[chain.length - 1].x}, ${chain[chain.length - 1].y}` : '—'}</dd>
      <dt>level</dt><dd>{levelLabel(rootLevel, chain.length - 1)}</dd>
      <dt>directions</dt><dd class="path">{rel ? rel.text : '—'}</dd>
      <dt>in view</dt><dd>{!marks ? '—'
        : marks.isSelLayer ? (marks.sibling ? 'neighbour layer' : 'this layer')
        : marks.onPath ? `trace, ${marks.below} below`
        : 'shadow only'}</dd>
    </dl>
  </div>
{/snippet}

<style>
  .ico { display: flex; color: #7fd1c1; }
  .ico.on { color: #66f08a; }
  .box { padding: 10px 12px; width: 100%; min-width: 200px; box-sizing: border-box;
         font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 0; }
  dt { color: #4d5560; }
  dd { margin: 0; color: #9aa4b0; text-align: right; }
  dd.path { color: #7fd1c1; }
</style>
