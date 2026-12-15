// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
// Web Worker: the coupled modes of strings with the palm or a finger on them (physics.js contactSegment),
// one per message, off the UI and audio threads. engine.js queues them and hands the results to the worklet.
import { prepareStringSet, contactSegment, fretClearances } from './physics.js';

let set = null;
let action = null;

self.onmessage = ({ data: m }) => {
  if (m.type === 'instrument') {
    set = prepareStringSet(m.stringSet, m.scaleIn, m.fitted);
    action = m.action;
    return;
  }
  // m.length: the fret that ends the vibrating part (0 after a note-off by the fretting hand)
  const xs = action ? fretClearances(action, m.s, set.scale, m.length).xs : [];
  const seg = contactSegment(set.strings[m.s], m.length, m.fmax, m.opts, m.contacts, xs);
  const arrays = [seg.beta, seg.fretRe, seg.fretIm, ...[seg.h, seg.v].flatMap((o) => [o.K, o.lamRe, o.lamIm, o.wt, o.Vr, o.Vi])];
  self.postMessage(seg, arrays.map((a) => a.buffer));
};
