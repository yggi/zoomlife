<script>
  import Pill from '../Pill.svelte';
  import Odometer from '../Odometer.svelte';

  /** The clock: transport, the tick reel, the rate, and what drives them. */
  let {
    open = $bindable(false), shown, order, maxHeight = '',
    playing = $bindable(false), speedMul = $bindable(1),
    ticks = 0, rate = 0, radix = 35328, epoch = 0, dir = 1,
    busy = false, onreset = () => {}, onreseed = () => {},
  } = $props();

  const items = $derived([
    { t: 'action', anchor: true, icon: playing ? 'pause' : 'play',
      title: playing ? 'pause' : 'play', active: playing,
      on: () => (playing = !playing) },
    { t: 'node', id: 'ticks', name: 'ticks', w: 4, tight: true, node: reel },
    { t: 'readout', id: 'rate', name: 'gen/s', w: 2, label: 'gen/s', node: rateReel },
    { t: 'slider', id: 'speed', name: 'speed', w: 4, label: 'speed', tap: false,
      value: speedMul, min: 0.1, max: 10, log: true,
      format: (v) => 'x' + v.toFixed(1), oninput: (v) => (speedMul = v) },
    { t: 'action', id: 'reset', name: 'reset', w: 1, icon: 'reset',
      title: 'reset', on: onreset },
    { t: 'action', id: 'reseed', name: 'reseed', w: 1, icon: 'reseed',
      title: 'reseed', on: onreseed },
    { t: 'caret' },
  ]);
</script>

<Pill expand="down" bind:open label="play" persistent {maxHeight} {shown} {order} {items} />

{#snippet reel()}
  <Odometer value={ticks} {rate} digits={5} decimals={3} height={27}
            {epoch} {dir} label="ticks" />
{/snippet}
{#snippet rateReel()}
  <Odometer value={rate} rate={0} digits={2} decimals={3} height={15}
            label="generations per second" />
{/snippet}
