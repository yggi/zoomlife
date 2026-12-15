<script>
  import Pill from '../Pill.svelte';
  import Odometer from '../Odometer.svelte';
  import Levels from '../Levels.svelte';

  /** Where you are: the three axes, and the chain of events that got you here. */
  let {
    open = $bindable(false), shown, order, maxHeight = '',
    x = 0, y = 0, z = 0, P = 2048,
    levels = [], levelOpen = [], minis = {}, viewport = null, liveFrac = 0,
    rootLevel = 0, rate = 0, radix = 35328,
    onpath = () => {},
  } = $props();

  const items = $derived([
    { t: 'action', anchor: true, icon: 'path', title: 'path', on: onpath },
    { t: 'node', id: 'x', name: 'x', w: 2, tight: true, node: xr },
    { t: 'node', id: 'y', name: 'y', w: 2, tight: true, node: yr },
    { t: 'node', id: 'z', name: 'z', w: 2, tight: true, node: zr },
    { t: 'caret' },
  ]);
</script>

<Pill expand="up" bind:open label="location" persistent {maxHeight}
      {shown} {order} {items} details={chain} />

{#snippet xr()}
  <Odometer value={x} rate={0} digits={4} decimals={0} height={27}
            prefix="X" label="x position" />
{/snippet}
{#snippet yr()}
  <Odometer value={y} rate={0} digits={4} decimals={0} height={27}
            prefix="Y" label="y position" />
{/snippet}
{#snippet zr()}
  <!-- Two integer places: the first is the sign slot, carrying "Z" at or below
       the root and a minus above it; the second is the leading digit. -->
  <Odometer value={z} rate={0} digits={2} decimals={3} height={27}
            signLabel="Z" label="level" />
{/snippet}
{#snippet chain()}
  <div class="box">
    <Levels {levels} {rootLevel} {rate} {radix} open={levelOpen} {minis}
            {viewport} {liveFrac} />
  </div>
{/snippet}

<style>
  .box { padding: 10px 12px; width: 100%; min-width: 240px; box-sizing: border-box; }
</style>
