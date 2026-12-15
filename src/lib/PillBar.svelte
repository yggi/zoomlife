<script>
  /**
   * A corner of the screen that holds pills.
   *
   * Pills lay out in a row and wrap when they run out of width, so a corner can
   * hold several without any of them being pushed off-screen. The bar owns the
   * corner; a pill only knows it is in one.
   */
  let { corner = 'bottom left', offset = 12, children } = $props();
  const [v, h] = $derived(String(corner).split(/\s+/));
</script>

<div class="bar {v} {h}" style="{v}:{offset}px">{@render children()}</div>

<style>
  .bar { position: absolute; z-index: 5; display: flex; gap: 8px;
         max-width: calc(100vw - 24px); }
  /* wrap-reverse REVERSES the cross axis, so flex-START is the visual bottom
     here. With flex-end every pill hung from the top of its line and was
     dragged upward whenever a neighbour grew. */
  .bar.bottom { flex-wrap: wrap-reverse; align-items: flex-start; }
  .bar.top    { flex-wrap: wrap; align-items: flex-start; }
  .bar.left   { left: 12px; justify-content: flex-start; }
  .bar.right  { right: 12px; justify-content: flex-end; }
</style>
