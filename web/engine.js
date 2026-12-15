// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
import {shapeAt} from "./chords.js";
import {
  MM, prepareStringSet, modeTable,
  coupledSegment, selectedSlots, fretSpaceCentre, liftContacts,
} from './physics.js';
const PLUCK_KEYS = ['pluckPosMm', 'ampMm', 'ampMmPalm', 'angleDeg', 'angleDegPalm', 'releaseMs', 'releaseMsPalm', 'pickSpeed',
  'pickSpeedPalm', 'pickMassG', 'pickStiffness', 'frictionNoise', 'travelSpeed', 'travelSpeedPalm', 'rubMs',
  'rubMsPalm', 'rubNextMs', 'rubNextSpreadMs', 'rubNextMsPalm', 'rubForce', 'rubForcePalm', 'rubAngle', 'hitImpulse', 'hitImpulsePalm',
  'upDepthScale', 'rubNextForce', 'rubNextForcePalm', 'rubStart', 'rubStartPalm', 'rubNextStart', 'upRubScale', 'upRubScalePalm', 'downNextHitScale',
  'downReleaseNextScale', 'downReleaseNextScalePalm', 'upRubNextMsPalm', 'upTravelSpeedPalm', 'rubFrictionNoise',
  'rubFrictionNoisePalm', 'depthFromPush', 'depthFromPushPalm', 'downNextDepthScale', 'downNextDepthScalePalm',
  'upBeforeLastDepthScale', 'upBeforeLastDepthScalePalm', 'rubDamping', 'rubDampingPalm', 'upRubDampingScale',
  'rubBandLo', 'rubBandHi', 'rubBandLoPalm', 'rubBandHiPalm', 'upRubNoiseScale', 'upReleaseScale', 'posSpreadMm', 'depthSpread',
  'hammerSpeed', 'hammerPad', 'pullMm', 'pullAngle', 'pullReleaseMs'];
const UI_ONLY_KEYS = ['outputDb', 'chordMode', 'muteToggle',
  'palmStrike', 'fmDamping', 'fmWidthMm', 'fmSecondFret',
  'offHands', 'offRightDelayMs', 'offPalmDamping', 'offStrike', 'offFingerDamping', 'offOnRelease',
  'offFlat', 'offFlatDamping', 'offFlatStrike'];
const PLAIN_RUB = { rubBandLo: 300, rubBandHi: 0, rubBandLoPalm: 300, rubBandHiPalm: 0, upRubNoiseScale: 1, upReleaseScale: 1 };
const STAGED = {
  angleDeg: 80, pickStiffness: 20000, pickSpeed: 2.7, pickSpeedPalm: 2.7, travelSpeed: 4.0, travelSpeedPalm: 2.0, frictionNoise: 0.7,
  rubMs: 22, rubMsPalm: 30, rubNextMs: 11, rubNextMsPalm: 10, releaseMs: 0.1, releaseMsPalm: 0.25,
  rubForce: 0.6, rubForcePalm: 0.6, rubNextForce: 0.4, rubNextForcePalm: 1.4, rubAngle: 20,
  ...PLAIN_RUB, rubStart: 0.1, rubStartPalm: 1, rubNextStart: 1, rubBandLo: 300, rubBandHi: 800, upRubNoiseScale: 0.2, upReleaseScale: 2,
  posSpreadMm: 5, depthSpread: 0.08,
  rubFrictionNoise: 2.5, rubFrictionNoisePalm: 0.7, depthFromPush: true, depthFromPushPalm: false,
  rubDamping: 2.0, rubDampingPalm: 0, upRubDampingScale: 0.1,
  rubNextSpreadMs: 4,
  ampMmPalm: 1.5, hitImpulse: 0, hitImpulsePalm: 0.6, upRubScale: 0.4, upRubScalePalm: 0.2, downNextHitScale: 0,
  downNextDepthScale: 0.5, downNextDepthScalePalm: 1, upBeforeLastDepthScale: 0.3, upBeforeLastDepthScalePalm: 1,
  downReleaseNextScale: 1, downReleaseNextScalePalm: 3,
  upRubNextMsPalm: 5, upTravelSpeedPalm: 4.0,
};
const CHUG_LIGHT = { ampMmPalm: 1.1, downNextDepthScalePalm: 0.1, rubNextMsPalm: 2, hitImpulsePalm: 0.3, rubMsPalm: 26,
  rubBandLoPalm: 300, rubBandHiPalm: 1500, rubFrictionNoisePalm: 0.35, muteDamping: 2.8 };
const MUTED_FMAX = 6000; // modes kept for strings muted by the fretting hand (coupled solve)

// Example instrument and performance settings. Calibrate for other guitars and players.
const params = {
  pluckPosMm: 100, ampMm: 1.5, angleDegPalm: 80, pickMassG: 0.5, upDepthScale: 0.6,
  ...STAGED,
  fmDamping: 5, fmWidthMm: 20, fmSecondFret: 2,
  hammerSpeed: 3.0, hammerPad: 5000, pullMm: 3, pullAngle: 0, pullReleaseMs: 0.1,
  selector: 'bridge', heightBassMm: 2, nonlinear: true, lateralOffsetMm: 0,
  inductanceH: 7.0, resistanceOhm: 8000, coilPf: 150, cablePf: 480, loadKohm: 200, eddyK2: 0, eddyTauUs: 0,
  fitted: true,
  sustain: 1.0, detuneCents: 0.3, vDamp: 1.5, fmax: 16000, stopSigma: 200,
  fretContact: true, // the frets stop the strings' vertical motion
  fretStiffness: Infinity, // N/m; Infinity: rigid
  muteOn: false, muteToggle: false, muteDamping: 2.0, mutePosMm: 10, muteWidthMm: 20, muteTrebleMm: 20,
  chordMode: 'power3', palmStrike: 0.2,
  offHands: 'both', offRightDelayMs: 0, offPalmDamping: 4.0, offStrike: 0.3, offFingerDamping: 0.5, offOnRelease: false,
  offFlat: true, offFlatDamping: 0.1, offFlatStrike: 0.4,
  outputDb: 5,
};
let set = null;
let instrument = null; // instrument JSON
let fitted = null;
let rawSet = null; // string set JSON
let layout = null; // pickup layout JSON
let tables = null; // decoded pickup tables (slot -> strings -> {...})
let ctx = null;
let node = null;
const frets = { 1: null, 2: null, 3: null, 4: 2, 5: 2, 6: 0 }; // null = not played (E5 to start)
let lastPlucked = null;
let leadString = null; // the string last picked, the lowest of a chord: the one the fingers (S D F G) come down on
const fingersDown = new Map(); // key -> { string, fret }: fingers on the string besides the shape's
const heldFret = {}; // string with such fingers -> the fret the shape holds it at
let shiftHeld = false;
let nextUp = false; // alternate picking: direction of the next J stroke
const NFRETS = 22;
function engineParams() {
  const p = {};
  for (const [k, v] of Object.entries(params)) {
    if (!PLUCK_KEYS.includes(k) && !UI_ONLY_KEYS.includes(k)) p[k] = v;
  }
  p.outputGain = 10 ** (params.outputDb / 20);
  p.contactCfg = contactConfigs();
  p.stopPalmDamping = stopPalmDamping();
  return p;
}
const MODES_KEEP = 260; // notes kept in the worklet (some 0.5 MB each)
const FINGER_OFF = { behindMm: 5, widthMm: 10, openFret: 3, strikeMassKg: 0.001, strikeDurationS: 0.003 };
let solver = null;
let solverBusy = null; // the job being computed
let modesQueue = []; // jobs { id, cfg, kind, s, note, length, fmax, opts, contacts, fingers }, first = next
const modesReady = new Map(); // id "config|string:note" -> true, least recently needed first

/** The palm that stops the strings presses at least as hard as the one that mutes them. */
function stopPalmDamping() {
  return Math.max(params.offPalmDamping, params.muteDamping);
}

/** What the coupled modes depend on besides string and fret, for a note held ('fret') or let go ('lift'),
 * with the palm off the strings, muting or stopping them. */
function contactConfigs() {
  const base = [instrument.id, params.fitted, params.sustain, params.detuneCents, params.vDamp, params.fmax].join('|');
  const palm = (c) => [c, params.mutePosMm, params.muteWidthMm, params.muteTrebleMm].join('|');
  const palms = { none: '-', mute: palm(params.muteDamping), stop: palm(stopPalmDamping()) };
  const cfg = (kind) => Object.fromEntries(Object.entries(palms).map(([k, p]) => [k, `${kind}|${base}|${p}`]));
  return { fret: cfg('fret'), lift: cfg(flatHand() ? `lift|flat|${params.offFlatDamping}` : `lift|${params.offFingerDamping}`) };
}

/** Do three fingers land flat on the strings at a note-off, or does one stay on them? */
function flatHand() {
  return params.offHands === 'both' && params.offFlat;
}

/** The fingers on a string whose note at `fret` was let go, hand: the lowest fret the hand holds. */
function fingersOff(fret, hand) {
  const finger = { behind: FINGER_OFF.behindMm * MM, width: FINGER_OFF.widthMm * MM };
  return liftContacts(set.scale, fret, flatHand() ? { ...finger, c: params.offFlatDamping, openFret: hand, extraFrets: [hand + 1, hand + 2] }
    : { ...finger, c: params.offFingerDamping, openFret: FINGER_OFF.openFret });
}

/** What the modes of a string are filed under, besides their config: its fret, and where the flat hand lands. */
const noteName = (kind, fret, hand) => (kind === 'lift' && flatHand() ? `${fret}@${hand}` : `${fret}`);

/** The states [kind, palm] a note-off can need (the palm mute itself aside). */
function noteOffStates() {
  const { offHands: hands, offRightDelayMs: d } = params;
  if (hands === 'left') return [['lift', 'none'], ['lift', 'mute']];
  if (hands === 'right') return [['fret', 'stop']];
  if (hands !== 'both') return [];
  return [['lift', 'stop'], ...(d > 0 ? [['lift', 'none'], ['lift', 'mute']] : d < 0 ? [['fret', 'stop']] : [])];
}

function startSolver() {
  if (!solver) {
    solver = new Worker(new URL('./solver.js',import.meta.url), { type: 'module' });
    solver.onmessage = ({ data }) => {
      const job = solverBusy;
      solverBusy = null;
      if (job && !job.stale && node) {
        modesReady.set(job.id, true);
        node.port.postMessage({ type: 'modes', cfg: job.cfg, kind: job.kind, s: job.s, note: job.note, modes: { ...data, fingers: job.fingers } });
        const old = [...modesReady.keys()].slice(0, Math.max(modesReady.size - MODES_KEEP, 0));
        for (const k of old) modesReady.delete(k);
        if (old.length) node.port.postMessage({ type: 'modes-drop', keys: old });
      }
      nextModesJob();
    };
    solver.onerror = (e) => console.error('solver.js:', e.message ?? e);
  }
  modesReady.clear();
  modesQueue = [];
  if (solverBusy) solverBusy.stale = true;
  solver.postMessage({ type: 'instrument', stringSet: rawSet, scaleIn: instrument.scale_length_in, fitted, action: instrument.action ?? null });
}

function nextModesJob() {
  if (!solver || solverBusy || modesQueue.length === 0) return;
  solverBusy = modesQueue.shift();
  solver.postMessage({ type: 'note', ...solverBusy });
}

/** Queue the modes that are missing, palm-muted and stopped: the current shape, then the power chords with
 * roots on strings 6 and 5 up to fret 12. Called whenever the shape or a parameter changes. */
function prewarmContacts() {
  if (!node || !solver) return;
  const cfgs = contactConfigs();
  const want = new Map();
  const states = [['fret', 'mute'], ...noteOffStates()];
  const add = ([kind, palm], s, fret, hand) => {
    if (fret === null || fret > NFRETS) return;
    const note = noteName(kind, fret, hand);
    want.set(`${cfgs[kind][palm]}|${s}:${note}`, { kind, palm, s, fret, hand, note });
  };
  for (const st of states) for (let s = 6; s >= 1; s--) add(st, s, frets[s], muteFret());
  const held = leadString === null ? null : heldFret[leadString] ?? frets[leadString];
  if (held !== null) for (const st of states) for (const n of [0, ...Object.values(FINGER_KEYS)]) add(st, leadString, held + n, muteFret());
  for (const id of want.keys()) if (modesReady.delete(id)) modesReady.set(id, true); // in use: keep longest
  for (const st of states) {
    for (let f = 0; f <= 12; f++) {
      const hand = f || 2; // the lowest fret held
      add(st, 6, f, hand); add(st, 5, f, hand); add(st, 5, f + 2, hand); add(st, 4, f + 2, hand); add(st, 3, f + 2, hand);
    }
  }
  const fmax = Math.min(params.fmax, 0.45 * ctx.sampleRate);
  const opts = { fitted: params.fitted, sustain: params.sustain, detuneCents: params.detuneCents, vDamp: params.vDamp };
  modesQueue = [];
  for (const [id, { kind, palm, s, fret, hand, note }] of want) {
    if (modesReady.has(id) || (solverBusy?.id === id && !solverBusy.stale)) continue;
    const {contacts,fingers}=contactPatch(kind,palm,s,fret,hand);
    modesQueue.push({ id, cfg: cfgs[kind][palm], kind, s, note, length: kind === 'lift' ? 0 : fret, fmax, opts, contacts, fingers });
  }
  nextModesJob();
}


export function contactPatch(kind,palm,s,fret,hand) {
  const [x0, x1] = palmPatch(s);
  const contacts = kind === 'lift' ? fingersOff(fret, hand) : [];
  const fingers = contacts.map(({ x0, x1 }) => [x0, x1]); // where they hit the string
  if (palm !== 'none') contacts.push({ x0, x1, c: palm === 'stop' ? stopPalmDamping() : params.muteDamping });
  return {contacts,fingers};
}

let pickSeed = 0;
let strokeHand = 1; // the lowest fret the hand held at the last stroke: where it lands at a note-off

/** One draw from a normal distribution, the same for the same stroke (its seed). */
function strokeNormal(seed) {
  let s = (seed * 2654435761) >>> 0;
  const uniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

const mutedCache = new Map(); // config -> id of a coupled segment posted to the worklet

/** Coupled modes of open string s with a fretting-hand finger in fret space muteFret. */
function mutedSegmentId(s, muteFret) {
  const key = [instrument.id, s, muteFret, params.fmDamping, params.fmWidthMm, params.fmSecondFret, params.sustain, params.fitted, params.fmax].join('|');
  if (mutedCache.has(key)) return mutedCache.get(key);
  const spec = set.strings[s];
  const tab = modeTable(spec, 0, Math.min(MUTED_FMAX, params.fmax), { sustain: params.sustain, fitted: params.fitted });
  const L = set.scale;
  const w = params.fmWidthMm * MM;
  const xs = [fretSpaceCentre(L, muteFret)];
  if (params.fmSecondFret > 0) xs.push(fretSpaceCentre(L, muteFret + params.fmSecondFret));
  const seg = coupledSegment(tab.h.sigma, tab.h.omega0, tab.beta,
    xs.map((x) => ({ x0: x - w / 2, x1: x + w / 2, c: params.fmDamping })), 0.5 * spec.mu * L);
  const id = key;
  mutedCache.set(key, id);
  if (node) node.port.postMessage({ type: 'muted', id, s, beta: tab.beta, seg });
  return id;
}

/** Compute the muted strings' modes of the current shape, and its palm-muted ones, ahead of the next stroke. */
let prewarmPending = false;
function prewarmMuted() {
  if (prewarmPending || !node) return;
  prewarmPending = true;
  setTimeout(() => {
    prewarmPending = false;
    prewarmContacts();
    const mf = muteFret();
    for (let s = 1; s <= 6; s++) if (frets[s] === null) mutedSegmentId(s, mf);
  }, 0);
}

/** Where the muting fingers lie: the lowest fretted position of the shape (at least fret 1). */
function muteFret() {
  const fs = Object.entries(frets).map(([s, f]) => heldFret[s] ?? f).filter((f) => f !== null && f > 0);
  return fs.length ? Math.min(...fs) : 1;
}

function pickOpts(down, xM) {
  const band = params.muteOn ? [params.rubBandLoPalm, params.rubBandHiPalm] : [params.rubBandLo, params.rubBandHi];
  return {
    xM,
    angleDeg: (() => { const a = params.muteOn ? params.angleDegPalm : params.angleDeg; return down ? a : 180 - a; })(),
    speed: params.muteOn ? params.pickSpeedPalm : params.pickSpeed,
    stiffness: params.pickStiffness, massKg: params.pickMassG * 1e-3,
    depthFromPush: params.muteOn ? params.depthFromPushPalm : params.depthFromPush,
    frictionNoise: params.frictionNoise,
    rubFrictionNoise: params.muteOn ? params.rubFrictionNoisePalm : params.rubFrictionNoise * (down ? 1 : params.upRubNoiseScale),
    rubBandHz: band[1] > 0 ? band : null, // a band of its own for the noise of the rub
    rubDamping: (params.muteOn ? params.rubDampingPalm : params.rubDamping) * (down ? 1 : params.upRubDampingScale),
    seed: ++pickSeed,
    rubAngleDeg: down ? params.rubAngle : 180 - params.rubAngle,
  };
}

/** Lateral string positions at the pick (interpolated layout spacing). */
function lateral(s, xM) {
  const sp = layout.string_spacing_mm ?? { nut: 35.0, bridge: 52.4 };
  const t = xM / set.scale;
  const spacing = (sp.bridge + (sp.nut - sp.bridge) * t) * MM;
  return ((3.5 - s) * spacing) / 5 + (sp.shift_bridge ?? 0) * (1 - t) * MM;
}

/** Send one stroke: strings in order, delays from the pick's travel. */
function sendStroke(strings, down) {
  if (!node || strings.length === 0) return;
  const mf = strokeHand = muteFret();
  const palm = params.muteOn;
  const vLat = palm ? (down ? params.travelSpeedPalm : params.upTravelSpeedPalm) : params.travelSpeed;
  const vPush = palm ? params.pickSpeedPalm : params.pickSpeed;
  const rub0 = palm ? params.rubMsPalm : params.rubMs;
  const rubNext = palm ? (down ? params.rubNextMsPalm : params.upRubNextMsPalm)
    : params.rubNextSpreadMs > 0
      ? Math.min(Math.max(params.rubNextMs + params.rubNextSpreadMs * strokeNormal(pickSeed + 1), 1), 30)
      : params.rubNextMs;
  const staged = rub0 > 0;
  const draw = (k) => Math.min(Math.max(strokeNormal(pickSeed + 1 + k * 1000003), -2.5), 2.5);
  const xM = Math.max(params.pluckPosMm + (params.posSpreadMm > 0 ? params.posSpreadMm * draw(1) : 0), 5) * MM;
  const depthM = (palm ? params.ampMmPalm : params.ampMm) * MM * (params.depthSpread > 0 ? 1 + params.depthSpread * draw(2) : 1);
  const lastPushed = strings.length - 1;
  const depthOf = (i) => {
    const d = depthM;
    if (down) return d * (i === 0 ? 1 : (palm ? params.downNextDepthScalePalm : params.downNextDepthScale));
    const before = palm ? params.upBeforeLastDepthScalePalm : params.upBeforeLastDepthScale;
    return d * params.upDepthScale * (i < lastPushed ? before : 1);
  };
  let t = 0;
  const items = strings.map((s, i) => {
    const fret = frets[s];
    const rubS = !staged ? 0 : (i === 0 ? rub0 : rubNext) * 1e-3;
    const delayS = staged ? t : Math.abs(lateral(s, xM) - lateral(strings[0], xM)) / vLat;
    if (i + 1 < strings.length) {
      t += rubS + depthOf(i) / vPush + Math.abs(lateral(strings[i + 1], xM) - lateral(s, xM)) / vLat;
    }
    const upS = down ? 1 : (palm ? params.upRubScalePalm : params.upRubScale);
    const rubF = i === 0
      ? (palm ? params.rubForcePalm : params.rubForce) * upS
      : ((palm ? params.rubNextForcePalm : params.rubNextForce) * depthOf(i)) / depthM;
    const next = down && i > 0;
    const rubStart = i > 0 ? params.rubNextStart : (palm ? params.rubStartPalm : params.rubStart);
    const hitJ = (palm ? params.hitImpulsePalm : params.hitImpulse) * 1e-3 * upS * (next ? params.downNextHitScale : 1);
    const releaseS = (palm ? params.releaseMsPalm : params.releaseMs) * 1e-3
      * (next ? (palm ? params.downReleaseNextScalePalm : params.downReleaseNextScale) : 1)
      * (down || palm ? 1 : params.upReleaseScale);
    return { s, fret, muteId: fret === null ? mutedSegmentId(s, mf) : null, delayS, stop:false, rubS, rubF, rubStart, hitJ, releaseS, depth: depthOf(i) };
  });
  send({ type: 'stroke', strings: items, pick: pickOpts(down, xM) });
}

/** One string, picked down (clicks, drags, keys 1-6). Muted strings are hit as muted. */
function pluck(string, fret) {
  if (fret === undefined) return;
  frets[string] = fret;
  sendStroke([string], true);
  if (fret !== null) leadString = string;
  prewarmMuted();
  if (fret !== null) {
    lastPlucked = { string, fret };
    updateNoteInfo();
  }
}

/** Only strings in the current shape are picked, including its open strings. */
function strum(down = true) {
  const order = down ? [6,5,4,3,2,1] : [1,2,3,4,5,6];
  const played = order.filter(s=>frets[s]!==null);
  if (!played.length) return;
  leadString = Math.max(...played);
  prewarmMuted();
  sendStroke(played,down);
  lastPlucked = {string:played[0],fret:frets[played[0]]};
  updateNoteInfo();
}

/** A physical drag crosses the strings one at a time, at the pointer's speed. */
export function pickString(s,down=true) {
  if (frets[s]===null) return;
  sendStroke([s],down);
  leadString=s;
  lastPlucked={string:s,fret:frets[s]};
  updateNoteInfo();
}

/** J: alternate picking (down, up, down, ...). */
function alternatePick() {
  strum(!nextUp);
  nextUp = !nextUp;
}

const FINGER_KEYS = { KeyS: 1, KeyD: 2, KeyF: 3, KeyG: 4 }; // a finger so many frets above the one held

/** The fretting hand takes string s to `fret` without the pick: a hammer-on up, a pull-off down. */
function fretTo(s, fret) {
  const from = frets[s] ?? 0;
  frets[s] = fret;
  strokeHand = muteFret();
  if (!node || fret === from) return;
  send({
    type: 'legato', s, fret, from,
    hammer: { speed: params.hammerSpeed, padStiffness: params.hammerPad },
    pull: { pullM: params.pullMm * MM, angleDeg: params.pullAngle, releaseS: params.pullReleaseMs * 1e-3 },
  });
  lastPlucked = { string: s, fret };
  updateNoteInfo();
}

/** The fret that ends string s now: that of the highest finger on it. */
const topFret = (s) => Math.max(heldFret[s], ...[...fingersDown.values()].filter((f) => f.string === s).map((f) => f.fret));

/** S D F G down: a finger comes down on the string last played, 1 to 4 frets above the one held. It sounds if it is the
 * highest on the string. */
function fingerDown(code) {
  const s = leadString;
  if (s === null || frets[s] === null) return;
  const fret = (heldFret[s] ?? frets[s]) + FINGER_KEYS[code];
  if (fret > NFRETS) return;
  heldFret[s] ??= frets[s];
  fingersDown.set(code, { string: s, fret });
  fretTo(s, topFret(s));
}

/** The finger leaves the string, which sounds at the next one's fret (a pull-off), if that finger was the highest. */
function fingerUp(code) {
  const finger = fingersDown.get(code);
  if (!finger) return;
  fingersDown.delete(code);
  const s = finger.string;
  fretTo(s, topFret(s));
  if (![...fingersDown.values()].some((f) => f.string === s)) delete heldFret[s];
}

/** The fingers besides the shape's are gone, without a sound (a note-off, another shape); strings: those, or all. */
function liftFingers(strings = [1, 2, 3, 4, 5, 6]) {
  for (const [code, f] of fingersDown) if (strings.includes(f.string)) fingersDown.delete(code);
  for (const s of strings) {
    if (heldFret[s] === undefined) continue;
    frets[s] = heldFret[s];
    delete heldFret[s];
  }
}

/** A click on the fretboard with the fretting hand alone. */
function legatoClick(s, fret) {
  const now = frets[s];
  liftFingers([s]);
  frets[s] = now;
  fretTo(s, fret);
  leadString = s;
  prewarmMuted();
}

export function playShape(shape) {
  liftFingers();
  const muted=[];
  for(let s=1;s<=6;s++) {
    frets[s]=shape[6-s];
    if(frets[s]===null) muted.push(s);
  }
  // Stop tails on strings that the new chord excludes, even when the pick skips them.
  if(muted.length) node?.port.postMessage({type:'damp',strings:muted});
  strum();
}

/** Palm contact [x0, x1] on string s. */
function palmPatch(s) {
  const off = (params.muteTrebleMm * (6 - s)) / 5;
  const c = params.mutePosMm + off;
  return [Math.max(c - params.muteWidthMm / 2, 0) * MM, (c + params.muteWidthMm / 2) * MM];
}
/** The palm hitting string s. */
function strikeOpts(s, speed) {
  const [x0, x1] = palmPatch(s);
  return { x0, x1, speed, massKg: 0.01, durationS: 0.004 };
}

/** The palm lands on the strings (Shift down): a palm strike if palmStrike > 0. */
function palmStrike() {
  if (!node || params.palmStrike <= 0) return;
  const strings = [];
  for (let s = 1; s <= 6; s++) {
    if (frets[s] !== null) strings.push({ string: s, fret: frets[s], opts: strikeOpts(s, params.palmStrike) });
  }
  node.port.postMessage({ type: 'strike', strings });
}

function updateMute() {
  const on = params.muteToggle || shiftHeld;
  if (on !== params.muteOn) {
    params.muteOn = on;
    node?.port.postMessage({ type: 'params', params: engineParams() });
  }
}

/** The hands stop the sounding strings. */
function noteOff() {
  if (!node) return;
  liftFingers();
  if (params.offHands === 'uniform') { node.port.postMessage({ type: 'damp', strings: [1, 2, 3, 4, 5, 6] }); return; }
  const strikes = {};
  if (params.offStrike > 0) for (let s = 1; s <= 6; s++) strikes[s] = strikeOpts(s, params.offStrike);
  const fingers = {};
  if (flatHand() && params.offFlatStrike > 0) {
    for (const s of Object.keys(frets)) {
      fingers[s] = { speed: params.offFlatStrike, massKg: FINGER_OFF.strikeMassKg, durationS: FINGER_OFF.strikeDurationS };
    }
  }
  send({
    type: 'note-off', hands: params.offHands, rightDelayS: params.offRightDelayMs * 1e-3, strikes, fingers, hand: flatHand() ? strokeHand : null,
  });
}
function layoutHeight() {
  return selectedSlots(layout, params.selector).at(-1).height_bass_mm;
}

function f32(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Float32Array(u8.buffer);
}

export function configure(profile) {
  ({instrument, rawSet, layout, fitted} = profile);
  set = prepareStringSet(rawSet, instrument.scale_length_in, fitted);
  const {coil, bridge} = profile;
  const strings = {};
  for (const [s, entry] of Object.entries(bridge.strings)) {
    strings[s] = {...entry, Fy: f32(entry.Fy), Fz: f32(entry.Fz)};
  }
  tables = {bridge: {type: bridge.type, strings}};
  Object.assign(params, {
    inductanceH: coil.eddy?.inductance_h ?? coil.inductance_h, resistanceOhm: coil.resistance_ohm, coilPf: coil.capacitance_pf,
    eddyK2: coil.eddy?.coupling_k2 ?? 0, eddyTauUs: coil.eddy?.time_constant_us ?? 0,
    cablePf: layout.load.cable_capacitance_pf, loadKohm: layout.load.load_ohm / 1e3,
  });

  params.heightBassMm = layoutHeight();
  return {stringSet: rawSet, scaleIn: instrument.scale_length_in, fitted, layout, tables,
    action: instrument.action, params: engineParams()};
}

let notify = () => {};
function updateNoteInfo() { if (!batch) notify(lastPlucked); }

export function attach(context, processor, onNote, useWorker = true) {
  ctx = context;
  node = processor;
  notify = onNote;
  mutedCache.clear();
  if (useWorker) {
    startSolver();
    prewarmMuted();
  }
}

export function press(code, down = true) {
  if (code === 'Shift') {
    if (down && !shiftHeld) palmStrike();
    shiftHeld = down;
    updateMute();
  } else if (FINGER_KEYS[code]) {
    if (down) fingerDown(code);
    else fingerUp(code);
  } else if (down) {
    if (code === 'Space' || code === 'KeyU') {
      strum(code === 'Space');
      nextUp = code === 'Space';
    } else if (code === 'KeyJ') alternatePick();
    else if (code === 'KeyM') {
      params.muteToggle = !params.muteToggle;
      updateMute();
    } else if (code === 'KeyL') {
      for (const key of Object.keys(CHUG_LIGHT)) {
        params[key] = params.light ? (STAGED[key] ?? 2) : CHUG_LIGHT[key];
      }
      params.light = !params.light;
      node.port.postMessage({type:'params',params:engineParams()});
      prewarmContacts();
    } else if (code === 'KeyX') noteOff();
    else if (/^Digit[1-6]$/.test(code)) {
      const s = 7 - Number(code.slice(-1));
      pluck(s, frets[s]);
    }
  }
}

export function playFret(s, f, legato = false) {
  if (legato && frets[s] === null) return false;
  if (legato) legatoClick(s, f);
  else playShape(shapeAt(s,f,params.chordMode));
  return true;
}

export function releaseKeys() {
  shiftHeld = false;
  liftFingers();
  updateMute();
}

export function cancel() {
  releaseKeys();
  node?.port.postMessage({type:'cancel',params:engineParams()});
}

// Prepare gestures on the UI thread. The audio clock dispatches them during playback.
let batch = null;
function send(message) {
  if (batch) batch.push(message);
  else node.port.postMessage(message);
}

export function score(song, side = 0, full = false) {
  const {strokes, pulls, lifts} = song.tracks[side];
  const timeline = [...strokes, ...pulls, ...lifts].sort((a,b) => a.t - b.t);
  const start = full ? 0 : timeline[0].t;
  const saved = {frets:{...frets}, strokeHand, pickSeed, lastPlucked, muteOn:params.muteOn};
  const events = [];
  try {
    pickSeed = 0;
    for (const e of timeline) {
      batch = [];
      if (e.picks) {
        for (let s=1;s<=6;s++) frets[s] = e.frets[6-s] < 0 ? null : e.frets[6-s];
        params.muteOn = e.palm;
        send({type:'palm',on:e.palm});
        sendStroke(e.picks.map(p => p.string), e.down);
        const stroke = batch.at(-1);
        stroke.pick.xM = e.x * MM;
        stroke.strings.forEach((it,i) => {
          const pick = e.picks[i];
          it.delayS = Math.max(0,pick.touch - e.t);
          it.rubS = Math.max(0,pick.push - pick.touch);
          it.depth = pick.depth * MM;
        });
      } else if (e.strings) noteOff();
      else {
        frets[e.string] = e.from;
        fretTo(e.string, e.fret);
      }
      events.push({t:e.t - start, messages:batch});
    }
  } finally {
    batch = null;
    Object.assign(frets,saved.frets);
    ({strokeHand,pickSeed,lastPlucked} = saved);
    params.muteOn = saved.muteOn;
  }
  return {events,duration:song.duration-start};
}

export {params,frets};
