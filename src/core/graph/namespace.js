/* FlowBlocks core — shared registry.
 * The legacy core is one `FB` object whose functions call each other through it (FB.index,
 * FB.mut.createModule, …). Each module in this folder registers its part on the same object,
 * so the ported code stays byte-for-byte comparable with the legacy editor. Import named
 * functions from `./index.js`, never from here. */
export const FB = {};
