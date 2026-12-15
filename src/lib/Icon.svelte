<script>
  import { ICONS } from './icons.js';

  /** One 24x24 path, at whatever size and colour the caller is using. */
  let { name = '', size = 18, spin = 0, label = '' } = $props();
</script>

<svg viewBox="0 0 24 24" width={size} height={size} aria-hidden={label ? undefined : 'true'}
     aria-label={label || undefined} role={label ? 'img' : undefined}
     style={spin ? `transform: rotate(${spin}deg)` : ''}>
  <path d={ICONS[name] ?? ''} fill="currentColor" />
</svg>

<style>
  svg { display: block; transition: transform .12s linear; }
</style>
