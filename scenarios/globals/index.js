const present =
  "AggregateError Array ArrayBuffer Atomics BigInt Boolean DataView Date Error FinalizationRegistry Float16Array Function Intl Iterator JSON Map Math Number Object Promise Proxy Reflect RegExp Set SharedArrayBuffer String Symbol Uint8Array WeakMap WeakRef console decodeURIComponent encodeURI escape eval event parseFloat wms";
const absent =
  "AsyncDisposableStack DisposableStack SuppressedError Temporal WebAssembly fetch setTimeout setInterval setImmediate queueMicrotask structuredClone URL URLSearchParams TextEncoder TextDecoder AbortController Buffer process require module global window self navigator crypto performance atob btoa Java Polyglot Graal load print";
wms.log(present.split(" ").filter((name) => !(name in globalThis)));
wms.log(absent.split(" ").filter((name) => name in globalThis));
wms.log("captureStackTrace" in Error, "pause" in Atomics, "toTemporalInstant" in Date.prototype);
