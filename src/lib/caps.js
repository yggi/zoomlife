export function capabilities() {
  return {
    crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' ? crossOriginIsolated : null,
    sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
    atomics: typeof Atomics !== 'undefined',
    hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : null,
    protocol: typeof location !== 'undefined' ? location.protocol : null,
    origin: typeof location !== 'undefined' ? location.origin : null,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
  };
}
