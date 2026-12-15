// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
// AudioWorklet: modal strings (2 polarizations) -> magnetic pickup -> RLC circuit.
// Strings: complex one-pole per state.
//   Fretted strings: diagonal modes (DiagonalSegment). With the palm on them, or muted by the
//   fretting hand: modes coupled by the contact (CoupledSegment), computed off this thread
//   (physics.js coupledSegment, contactSegment) and posted here. Until a palm-muted note's modes
//   arrive it sounds with the last ones known for it, else with the palm in diagonal form.
// Note-off: the fretting hand lets the note go, whose motion is
//   carried over to the open string with the finger still on it, and / or the palm lands.
// Legato: the fretting hand changes the string's length while it sounds. The motion is
//   carried over to the new length; the string starts out held where the finger has it, and is let go.
// Pick: moving one-sided contact: the force comes from the pick's
//   motion and the string's response, sample by sample while the pick touches the string.
// Pickup: rank-1 "effective point" form of the magnetic-charge model, from field gradient tables.
import {
  MM, PF, prepareStringSet, modeTable, dampedOmega,
  slotPosition, slotHeight, equivalentCircuit, circuitFilter, patchMean, strikeProfile, fretClearances,
  projectSegment, selectedSlots, carryOver, heightOver, holdingForce, hammerDescent, hammerShape, pullShape, slipOff,
} from './physics.js';

const MAX_VOICES_PER_STRING = 3;
export const SNAPSHOT_EVERY = 1024; // samples

/** Aperture-weighted mode shape of mode beta at a pickup slot (weights sum to 1). */
function apertureShape(T, x, b) {
  let S = 0;
  for (let k = 0; k < T.s.length; k++) S += T.w[k] * Math.sin(b * (x + T.s[k]));
  return S;
}

/** Input vector of a modal force b [N per unit force], times dt, on a polarization. */
function inputVector(o, b, modalMass) {
  const dt = 1 / sampleRate;
  if (o.diag) return [b.map((v) => (v / modalMass) * dt), new Float64Array(o.J)];
  const [re, im] = projectSegment(o.seg, b);
  return [re.map((v) => v * dt), im.map((v) => v * dt)];
}

/** Modal displacements and velocities (free-string basis) of a polarization. */
function toPhysical(o) {
  const { J, zr, zi } = o;
  if (o.diag) {
    const q = zi.map((v, n) => v / o.w[n]);
    return [q, zr.map((v, n) => v - o.sig[n] * q[n])];
  }
  const { N, Vr, Vi, lamRe, lamIm, wt } = o.seg;
  const q = new Float64Array(N); const qd = new Float64Array(N);
  for (let j = 0; j < J; j++) {
    const ar = wt[j] * zr[j]; const ai = wt[j] * zi[j];
    const br = ar * lamRe[j] - ai * lamIm[j]; const bi = ar * lamIm[j] + ai * lamRe[j];
    for (let n = 0; n < N; n++) {
      const x = Vr[n * J + j]; const y = Vi[n * J + j];
      q[n] += x * ar - y * ai;
      qd[n] += x * br - y * bi;
    }
  }
  return [q, qd];
}

/** Set the state of a polarization from modal displacements and velocities. */
function fromPhysical(o, q, qd) {
  const { J, zr, zi } = o;
  if (o.diag) {
    for (let n = 0; n < Math.min(J, q.length); n++) { zr[n] = qd[n] + o.sig[n] * q[n]; zi[n] = o.w[n] * q[n]; }
    return;
  }
  const { seg } = o;
  const N = Math.min(seg.N, q.length);
  zr.fill(0); zi.fill(0);
  for (let n = 0; n < N; n++) {
    const a = seg.modalMass * qd[n]; const b = seg.K[n] * q[n];
    for (let j = 0; j < J; j++) {
      const l2 = seg.lamRe[j] ** 2 + seg.lamIm[j] ** 2;
      const ur = a - (b * seg.lamRe[j]) / l2; const ui = (b * seg.lamIm[j]) / l2; // M q' - K q / lam
      const x = seg.Vr[n * J + j]; const y = seg.Vi[n * J + j];
      zr[j] += x * ur - y * ui;
      zi[j] += x * ui + y * ur;
    }
  }
}

class Voice {
  /** key: fret number; 'm:<id>' for an open string muted by the fretting hand; 'l:<note>' for an open
   * string whose note was let go, the finger still touching it (note: its fret, with '@<fret>' of the hand
   * when three fingers land flat on the string). before: the voice of that
   * note, or of the one before a hammer-on or pull-off, whose motion goes on. */
  constructor(proc, s, key, before = null) {
    this.proc = proc;
    this.s = s;
    this.key = key;
    this.muted = typeof key === 'string' && key[0] === 'm';
    this.lifted = typeof key === 'string' && key[0] === 'l';
    this.note = this.lifted ? key.slice(2) : String(key); // what its modes are filed under
    this.fret = this.muted || this.lifted ? 0 : key; // the fret that ends the vibrating part
    this.stopped = false;
    // forces with a given course: the palm, the fingers landing (patches, on v); the finger of a legato note (modal)
    this.strikes = before ? before.strikes.filter((st) => st.patches) : [];
    this.pick = null; // moving pick contact
    this.blockCount = 0;
    this.h = null;
    this.v = null;
    this.rebuild();
    if (before) {
      const [h, v] = [before.h, before.v].map(toPhysical);
      const [qh, dh, qv, dv] = carryOver([...h, ...v], before.beta, this.beta, this.L, Math.min(before.L, this.L));
      fromPhysical(this.h, qh, dh);
      fromPhysical(this.v, qv, dv);
    }
  }

  rebuild() {
    // coupled modes { L, beta, h, v }: the fretting hand's fingers on an open string, or the palm
    const { proc } = this;
    const c = this.muted ? proc.muted[this.key.slice(2)].modes
      : this.lifted ? proc.contactModes('lift', this.s, this.note)
        : proc.palm() !== 'none' ? proc.contactModes('fret', this.s, this.note) : null;
    if (c) this.buildCoupled(c);
    else this.buildDiagonal();
    this.coupled = c;
    if (this.pick) this.pickVectors();
    this.strikeGains();
    this.fretVectors();
  }

  /** Frets under the vibrating part: per fret, the readout of the
   * vertical displacement (+ toward the body) and the input of a unit force, on the v polarization. */
  fretVectors() {
    const proc = this.proc;
    this.frets = null;
    if (!proc.params.fretContact || !proc.action) return;
    const { xs, gaps } = fretClearances(proc.action, this.s, proc.set.scale, this.fret);
    if (xs.length === 0) return;
    const o = this.v;
    const { J } = o;
    const K = xs.length;
    const dt = 1 / sampleRate;
    const rqr = new Float64Array(K * J); const rqi = new Float64Array(K * J);
    const gr = new Float64Array(K * J); const gi = new Float64Array(K * J);
    const bcoef = new Float64Array(J); // bound on |readout| over the frets, per mode
    for (let k = 0; k < K; k++) {
      const base = k * J;
      if (o.diag) {
        for (let n = 0; n < J; n++) {
          const phi = Math.sin(this.beta[n] * xs[k]);
          rqi[base + n] = -phi / o.w[n];
          gr[base + n] = (phi / this.modalMass) * dt;
        }
      } else {
        // projections prepared with the modes (physics.js contactSegment), or done here (muted strings)
        const { wt } = o.seg; const pre = this.coupled.fretRe;
        const [re, im] = pre ? [pre.subarray(base, base + J), this.coupled.fretIm.subarray(base, base + J)]
          : projectSegment(o.seg, this.beta.map((b) => Math.sin(b * xs[k])));
        for (let j = 0; j < J; j++) {
          rqr[base + j] = wt[j] * re[j]; rqi[base + j] = wt[j] * im[j];
          gr[base + j] = re[j] * dt; gi[base + j] = im[j] * dt;
        }
      }
      for (let j = 0; j < J; j++) bcoef[j] = Math.max(bcoef[j], Math.hypot(rqr[base + j], rqi[base + j]));
    }
    // implicit contact: the displacement at the next sample, and its
    // change per unit force now, fret by fret (A)
    const rpr = new Float64Array(K * J); const rpi = new Float64Array(K * J);
    for (let i = 0; i < K * J; i++) {
      const n = i % J;
      rpr[i] = rqr[i] * o.pr[n] - rqi[i] * o.pi[n];
      rpi[i] = rqr[i] * o.pi[n] + rqi[i] * o.pr[n];
    }
    const A = new Float64Array(K * K);
    for (let a = 0; a < K; a++) {
      for (let b = 0; b < K; b++) {
        let s = 0;
        for (let j = 0; j < J; j++) s += rpr[a * J + j] * gr[b * J + j] - rpi[a * J + j] * gi[b * J + j];
        A[a * K + b] = s;
      }
    }
    const k = proc.params.fretStiffness;
    this.frets = {
      K, J, rpr, rpi, gr, gi, bcoef, A, gaps: Float64Array.from(gaps), minGap: Math.min(...gaps),
      invK: Number.isFinite(k) && k > 0 ? 1 / k : 0, pen: new Float64Array(K), act: new Int32Array(K),
      M: new Float64Array(K * K), f: new Float64Array(K), hits: 0,
    };
  }

  /** Can the string reach a fret now (bound on the vertical displacement above the smallest gap)? */
  fretReach() {
    const fr = this.frets;
    if (!fr) return false;
    const { zr, zi } = this.v;
    let a = 0;
    for (let j = 0; j < fr.J; j++) a += Math.hypot(zr[j], zi[j]) * fr.bcoef[j];
    return a > fr.minGap;
  }

  /** Fretted string without the palm (or before its coupled modes are there): one pole per mode,
   * z = (q' + sigma q) + i omega_d q (as in sim). */
  buildDiagonal() {
    const p = this.proc.params;
    const dt = 1 / sampleRate;
    const spec = this.proc.set.strings[this.s];
    const tab = modeTable(spec, this.fret, Math.min(p.fmax, 0.45 * sampleRate), {
      fitted: p.fitted,
      sustain: p.sustain,
      detuneCents: p.detuneCents,
      vDamp: p.vDamp,
      // palm at a slant: the contact on string 1 is muteTrebleMm further than on string 6
      mute: this.proc.palm() !== 'none' ? (() => {
        const c = p.mutePosMm + ((p.muteTrebleMm ?? 0) * (6 - this.s)) / 5;
        return { x0: Math.max((c - p.muteWidthMm / 2) * MM, 0), x1: (c + p.muteWidthMm / 2) * MM,
          c: this.proc.stopPalm ? p.stopPalmDamping : p.muteDamping };
      })() : null,
    });
    const J = tab.M;
    const extra = this.stopped ? p.stopSigma : 0;
    const mk = (pol, old) => {
      const o = newPol(J, this.proc.slots.length);
      o.diag = true;
      o.sig = new Float64Array(J);
      o.w = new Float64Array(J);
      for (let n = 0; n < J; n++) {
        const sig = pol.sigma[n] + extra;
        const w = dampedOmega(pol.omega0[n], sig);
        const r = Math.exp(-sig * dt);
        o.pr[n] = r * Math.cos(w * dt);
        o.pi[n] = r * Math.sin(w * dt);
        o.w[n] = w;
        o.sig[n] = sig;
      }
      if (old) fromPhysical(o, ...toPhysical(old)); // q and q' continuous
      // outputs: displacement Re(-i S / w z), velocity Re(S (1 + i sig / w) z)
      this.proc.slots.forEach((slot, j) => {
        const x = slotPosition(slot, this.s);
        const T = this.proc.tables[slot.name].strings[this.s];
        for (let n = 0; n < J; n++) {
          const S = apertureShape(T, x, tab.beta[n]);
          o.qr[j][n] = 0;
          o.qi[j][n] = -S / o.w[n];
          o.vr[j][n] = S;
          o.vi[j][n] = (S * o.sig[n]) / o.w[n];
        }
      });
      return o;
    };
    this.h = mk(tab.h, this.h);
    this.v = mk(tab.v, this.v);
    this.L = tab.L;
    this.beta = tab.beta;
    this.modalMass = 0.5 * spec.mu * tab.L;
  }

  /** String touched by the fretting hand's fingers or the palm: eigenmodes with the contact.
   * c: { L, beta, h, v } (fingers: the same solution for h and v). */
  buildCoupled(c) {
    const p = this.proc.params;
    const dt = 1 / sampleRate;
    const extra = this.stopped ? p.stopSigma : 0;
    const shapes = this.proc.slots.map((slot) => {
      const x = slotPosition(slot, this.s);
      const T = this.proc.tables[slot.name].strings[this.s];
      return c.beta.map((b) => apertureShape(T, x, b));
    });
    const mk = (seg, old) => {
      const { J, lamRe, lamIm, wt } = seg;
      const o = newPol(J, this.proc.slots.length);
      o.diag = false;
      o.seg = seg;
      for (let j = 0; j < J; j++) {
        const r = Math.exp((lamRe[j] - extra) * dt);
        o.pr[j] = r * Math.cos(lamIm[j] * dt);
        o.pi[j] = r * Math.sin(lamIm[j] * dt);
      }
      if (old && old.seg === seg) { o.zr.set(old.zr); o.zi.set(old.zi); } else if (old) fromPhysical(o, ...toPhysical(old));
      shapes.forEach((S, jj) => {
        const [re, im] = projectSegment(seg, S);
        for (let j = 0; j < J; j++) {
          const qr = wt[j] * re[j]; const qi = wt[j] * im[j];
          o.qr[jj][j] = qr; o.qi[jj][j] = qi;
          o.vr[jj][j] = qr * lamRe[j] - qi * lamIm[j]; o.vi[jj][j] = qr * lamIm[j] + qi * lamRe[j];
        }
      });
      return o;
    };
    this.h = mk(c.h, this.h);
    this.v = mk(c.v, this.v);
    this.L = c.L;
    this.beta = c.beta;
    this.modalMass = 0.5 * this.proc.set.strings[this.s].mu * c.L;
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.pick = null;
    this.rebuild();
  }

  /** A pick contact; starts after `delay` samples. */
  setPick(o, delay) {
    const a = (o.angleDeg * Math.PI) / 180;
    this.pick = {
      x: Math.min(Math.max(o.xM, 0.005), 0.95 * this.L),
      dh: Math.cos(a), dv: Math.sin(a),
      speed: o.speed, depth: o.depth, k: o.stiffness,
      relN: Math.max(Math.round(o.releaseS * sampleRate), 1),
      stop: o.stop, mass: o.massKg, s: 0, sd: o.speed, // stop: the free pick collides (mass only)
      n: -delay, phase: 'approach', f0: 0, kr: 0, s0: 0, t0: 0,
      fromPush: !!o.depthFromPush, u0: 0, // where the depth is counted from
      kappa: o.stop ? 0 : (o.frictionNoise ?? 0), // during the push; during the rub:
      kappaRub: o.stop ? 0 : (o.rubFrictionNoise ?? o.frictionNoise ?? 0),
      noise: null,
      // impact -> rub -> main push
      rubS: o.stop ? 0 : (o.rubS ?? 0), rubF: o.rubForceN ?? 0, hitJ: o.hitImpulseNs ?? 0, hitS: 0.3e-3,
      rubA0: o.rubStart ?? 0, // rub force at contact, re rubF
      rubNoise: null, // the noise of the rub: the same one, or in a band of its own
      c: o.stop ? 0 : (o.rubDamping ?? 0), // resistance of the held pick during the rub
      rh: Math.cos(((o.rubAngleDeg ?? o.angleDeg) * Math.PI) / 180),
      rv: Math.sin(((o.rubAngleDeg ?? o.angleDeg) * Math.PI) / 180),
    };
    if (!o.stop && Math.max(o.frictionNoise ?? 0, o.rubFrictionNoise ?? 0) > 0) {
      const n = Math.round((0.25 + (o.rubS ?? 0)) * sampleRate) + 16;
      [this.pick.noise, this.pick.rubNoise] = frictionNoise(n, o.seed ?? 1, o.rubBandHz ?? null);
    }
    this.pickVectors();
  }

  /** Readout of the deflection along the push direction, and the input of a unit force. */
  pickVectors() {
    const pk = this.pick;
    const dt = 1 / sampleRate;
    const phi = this.beta.map((b) => Math.sin(b * pk.x));
    // friction acts across the push direction: d_perp = (-dv, dh); the rub force along (rh, rv)
    // and its friction across it (-rv, rh)
    for (const [o, dir, perp, rd, rp] of [[this.h, pk.dh, -pk.dv, pk.rh, -pk.rv], [this.v, pk.dv, pk.dh, pk.rv, pk.rh]]) {
      const { J } = o;
      const [ur, ui] = inputVector(o, phi, this.modalMass);
      o.u0r = ur; o.u0i = ui; // unit-force input (no direction)
      o.rd = rd; o.rp = rp;
      o.gr = ur.map((v) => v * dir); o.gi = ui.map((v) => v * dir);
      o.pgr = ur.map((v) => v * perp); o.pgi = ui.map((v) => v * perp);
      o.rqr = new Float64Array(J); o.rqi = new Float64Array(J);
      o.rvr = new Float64Array(J); o.rvi = new Float64Array(J); // velocity of the string there (no direction)
      if (o.diag) {
        for (let n = 0; n < J; n++) {
          o.rqi[n] = (-phi[n] / o.w[n]) * dir;
          o.rvr[n] = phi[n]; o.rvi[n] = (phi[n] * o.sig[n]) / o.w[n];
        }
      } else {
        const { wt, lamRe, lamIm } = o.seg;
        for (let j = 0; j < J; j++) {
          const qr = (wt[j] * ur[j]) / dt; const qi = (wt[j] * ui[j]) / dt;
          o.rqr[j] = qr * dir; o.rqi[j] = qi * dir;
          o.rvr[j] = qr * lamRe[j] - qi * lamIm[j]; o.rvi[j] = qr * lamIm[j] + qi * lamRe[j];
        }
      }
      // the resistance, with the velocity after its own force: f = -cv v0, cv = c / (1 + c m), m = velocity per unit force
      let m = 0;
      for (let j = 0; j < J; j++) m += o.rvr[j] * ur[j] - o.rvi[j] * ui[j];
      o.cv = pk.c / (1 + pk.c * m);
    }
  }

  /** The palm or the fingers hitting the string:
   * a half-sine force over each patch [x0, x1]; patches: those hit at once, each with the whole force. */
  setStrike({ patches, speed, massKg, durationS }) {
    if (this.muted) return;
    this.strikes.push({ patches, pol: 'v', profile: strikeProfile(sampleRate, speed, massKg, durationS), pos: 0, gr: null, gi: null });
    this.strikeGains();
  }

  strikeGains() {
    for (const st of this.strikes) {
      const b = st.patches ? this.beta.map((be) => st.patches.reduce((a, [x0, x1]) => a + patchMean(be, x0, x1), 0))
        : holdingForce(this.proc.set.strings[this.s], this.beta, this.L, st.shape(this.beta, this.L)).map((f) => f * st.displacement);
      [st.gr, st.gi] = inputVector(this[st.pol], b, this.modalMass);
    }
  }

  /** The string starts out held in `shape` (1 where the finger has it), displaced by (h, v) there, and is let go as
   * `profile` goes from 1 to 0: on top of its motion, the state at rest under the force. */
  letGo(shape, h, v, profile) {
    const first = this.strikes.length;
    for (const [pol, displacement] of [['h', h], ['v', v]]) this.strikes.push({ shape, displacement, pol, profile, pos: 0, gr: null, gi: null });
    this.strikeGains();
    for (const { pol, gr, gi } of this.strikes.slice(first)) {
      const { J, pr, pi, zr, zi } = this[pol];
      for (let j = 0; j < J; j++) { // z = g f / (1 - p)
        const a = 1 - pr[j]; const b = -pi[j]; const m = a * a + b * b;
        zr[j] += (profile[0] * (gr[j] * a + gi[j] * b)) / m;
        zi[j] += (profile[0] * (gi[j] * a - gr[j] * b)) / m;
      }
    }
  }

  /** Where the string is (h, v) at x [m]. */
  displacementAt(x) {
    return [this.h, this.v].map((o) => toPhysical(o)[0].reduce((a, q, n) => a + q * Math.sin(this.beta[n] * x), 0));
  }

  /** The finger comes down on the string, `height` above the fret that ends it now.
   * endH, endV: where the old motion had the string there. */
  hammerOn(height, endH, endV, { speed, padStiffness }) {
    const spec = this.proc.set.strings[this.s];
    // that displacement has no place in the new modes; it is in there as the plain series of a jump
    const jump = hammerShape(this.beta, this.L, false);
    for (const [o, d] of [[this.h, endH], [this.v, endV]]) {
      const [q, qd] = toPhysical(o);
      fromPhysical(o, q.map((x, n) => x - d * jump[n]), qd);
    }
    const v = endV - height;
    this.letGo(hammerShape, endH, v, hammerDescent(sampleRate, Math.hypot(endH, v), Math.sqrt(spec.T * spec.mu), speed, padStiffness));
  }

  /** The finger that held the string at x, pressed down by `height`, drags it and lets it slip off. */
  pullOff(x, height, { pullM, angleDeg, releaseS }) {
    const a = (angleDeg * Math.PI) / 180;
    this.letGo((beta, L) => pullShape(beta, L, x), pullM * Math.cos(a), height + pullM * Math.sin(a), slipOff(sampleRate, releaseS));
  }

  /** Advance N samples, adding displacement/velocity at each pickup slot into acc. */
  run(N, acc) {
    const hit = this.strikes;
    const pk = this.pick;
    // a strike can drive the string onto the frets before the block is over
    if ((pk && pk.phase !== 'done' && pk.n + N > 0) || (this.frets && hit.length) || this.fretReach()) {
      runContact(this, N, acc, hit);
    } else {
      if (pk && pk.phase !== 'done') pk.n += N;
      runPol(this.h, N, acc, 0, strikesOn('h', hit));
      runPol(this.v, N, acc, 2, strikesOn('v', hit));
    }
    if (hit.length) {
      for (const st of hit) st.pos += N;
      this.strikes = hit.filter((st) => st.pos < st.profile.length);
    }
    if (pk && pk.phase === 'done') this.pick = null;
    this.blockCount++;
  }

  busy() {
    return this.strikes.length > 0 || (this.pick !== null && this.pick.phase !== 'done');
  }

  amplitude() {
    let a = 0;
    for (const o of [this.h, this.v]) {
      const s = o.qi[0];
      for (let n = 0; n < o.J; n++) a += Math.hypot(o.zr[n], o.zi[n]) * (Math.abs(s[n]) + Math.abs(o.qr[0][n]) + 1e-6);
    }
    return a;
  }

  /** Modal displacements (free-string basis) for drawing. */
  modal(o) {
    return Float32Array.from(toPhysical(o)[0]);
  }
}

const NO_STRIKES = [];
const strikesOn = (pol, strikes) => (strikes.length ? strikes.filter((st) => st.pol === pol) : NO_STRIKES);

/** In place: 2nd-order Butterworth high-pass at lo (RBJ, Q = 1/sqrt 2), then a first-order low-pass at hi if it is
 * given (bilinear, like scipy's butter), and unit RMS. */
function band(x, lo, hi) {
  const w0 = (2 * Math.PI * lo) / sampleRate;
  const c = Math.cos(w0); const al = Math.sin(w0) / Math.SQRT2; const a0 = 1 + al;
  const b0 = (1 + c) / 2 / a0; const b1 = -(1 + c) / a0; const b2 = b0; const a1 = (-2 * c) / a0; const a2 = (1 - al) / a0;
  const t = hi ? Math.tan((Math.PI * hi) / sampleRate) : 0; const g1 = t / (1 + t); const p1 = (1 - t) / (1 + t);
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0; let l = 0; let e = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    if (hi) l = g1 * (y + y1) + p1 * l;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = hi ? l : y; e += x[i] * x[i];
  }
  const g = 1 / Math.sqrt(e / x.length + 1e-30);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

/** Unit-RMS Gaussian noise high-passed at 1 kHz, and the one of the rub: the same, or between bandHz = [lo, hi]
 *. */
function frictionNoise(n, seed, bandHz) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s + 0.5) / 4294967296; };
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const rub = bandHz ? band(x.slice(), bandHz[0], bandHz[1]) : null;
  band(x, 1000, 0);
  return [x, rub ?? x];
}

function newPol(J, nSlots) {
  const arr = () => Array.from({ length: nSlots }, () => new Float64Array(J));
  return {
    J, pr: new Float64Array(J), pi: new Float64Array(J), zr: new Float64Array(J), zi: new Float64Array(J),
    qr: arr(), qi: arr(), vr: arr(), vi: arr(),
  };
}

// acc[j] = [yh, vh, yv, vv]; off = 0 for h, 2 for v. Input: the strikes on that polarization.
// Outputs are Re(w z) with complex weights per state: y += qr r - qi i, v += vr r - vi i.
function runPol(o, N, acc, off, strikes) {
  if (strikes.length) { runStruck(o, N, acc, off, strikes); return; }
  const { J, pr, pi, zr, zi } = o;
  const nSlots = acc.length;
  const y0 = acc[0][off]; const v0 = acc[0][off + 1];
  const qr0 = o.qr[0]; const qi0 = o.qi[0]; const vr0 = o.vr[0]; const vi0 = o.vi[0];
  const two = nSlots > 1;
  const y1 = two ? acc[1][off] : null; const v1 = two ? acc[1][off + 1] : null;
  const qr1 = two ? o.qr[1] : null; const qi1 = two ? o.qi[1] : null;
  const vr1 = two ? o.vr[1] : null; const vi1 = two ? o.vi[1] : null;
  for (let n = 0; n < J; n++) {
    let r = zr[n]; let i = zi[n];
    const a = pr[n]; const b = pi[n];
    const ar = qr0[n]; const ai = qi0[n]; const br = vr0[n]; const bi = vi0[n];
    if (!two) {
      for (let k = 0; k < N; k++) {
        const nr = a * r - b * i;
        i = a * i + b * r; r = nr;
        y0[k] += ar * r - ai * i; v0[k] += br * r - bi * i;
      }
    } else {
      const cr = qr1[n]; const ci = qi1[n]; const dr = vr1[n]; const di = vi1[n];
      for (let k = 0; k < N; k++) {
        const nr = a * r - b * i;
        i = a * i + b * r; r = nr;
        y0[k] += ar * r - ai * i; v0[k] += br * r - bi * i;
        y1[k] += cr * r - ci * i; v1[k] += dr * r - di * i;
      }
    }
    zr[n] = r; zi[n] = i;
  }
}

/** runPol for the few blocks in which the palm or the fingers move the string. */
function runStruck(o, N, acc, off, strikes) {
  const { J, pr, pi, zr, zi } = o;
  for (let n = 0; n < J; n++) {
    let r = zr[n]; let i = zi[n];
    const a = pr[n]; const b = pi[n];
    for (let k = 0; k < N; k++) {
      let nr = a * r - b * i; let ni = a * i + b * r;
      for (const { gr, gi, profile, pos } of strikes) {
        const q = pos + k;
        if (q < profile.length) { nr += gr[n] * profile[q]; ni += gi[n] * profile[q]; }
      }
      r = nr; i = ni;
      for (let j = 0; j < acc.length; j++) {
        acc[j][off][k] += o.qr[j][n] * r - o.qi[j][n] * i;
        acc[j][off + 1][k] += o.vr[j][n] * r - o.vi[j][n] * i;
      }
    }
    zr[n] = r; zi[n] = i;
  }
}

const HIT = []; // scratch of runContact: the strikes acting at this sample [re, im of the input, force]

/** Frets: one-sided contacts on the vertical polarization, solved implicitly without contact damping: for the frets the string would pass
 * at the next sample, (I/K + A) f = u_next - gap with f >= 0 (K = Infinity: rigid). */
function fretStep(fr, zr, zi) {
  const { K, J, rpr, rpi, gaps, pen, act, M, f, A } = fr;
  let na = 0;
  for (let a = 0; a < K; a++) {
    const base = a * J;
    let u = 0;
    for (let j = 0; j < J; j++) u += rpr[base + j] * zr[j] - rpi[base + j] * zi[j];
    pen[a] = u - gaps[a];
    if (pen[a] > 0) act[na++] = a;
  }
  while (na > 0) {
    // Gaussian elimination on the small active set (diagonally dominant in practice)
    for (let r = 0; r < na; r++) {
      for (let c = 0; c < na; c++) M[r * na + c] = A[act[r] * K + act[c]] + (r === c ? fr.invK : 0);
      f[r] = pen[act[r]];
    }
    for (let c = 0; c < na; c++) {
      const d = M[c * na + c];
      for (let r = c + 1; r < na; r++) {
        const m = M[r * na + c] / d;
        for (let cc = c; cc < na; cc++) M[r * na + cc] -= m * M[c * na + cc];
        f[r] -= m * f[c];
      }
    }
    for (let r = na - 1; r >= 0; r--) {
      let v = f[r];
      for (let c = r + 1; c < na; c++) v -= M[r * na + c] * f[c];
      f[r] = v / M[r * na + r];
    }
    let keep = 0;
    for (let r = 0; r < na; r++) if (f[r] >= 0) keep++;
    if (keep === na) break;
    let w = 0;
    for (let r = 0; r < na; r++) if (f[r] >= 0) act[w++] = act[r];
    na = w;
  }
  if (na > 0) fr.hits++;
  for (let r = 0; r < na; r++) {
    const base = act[r] * J;
    const ff = f[r];
    for (let j = 0; j < J; j++) { zr[j] -= fr.gr[base + j] * ff; zi[j] -= fr.gi[base + j] * ff; }
  }
}

/** Sample by sample while the pick touches the string or the string can reach a fret
 *. */
function runContact(voice, N, acc, strikes) {
  const pk = voice.pick && voice.pick.phase !== 'done' ? voice.pick : null;
  const frets = voice.frets;
  const pols = [[voice.h, 0, strikesOn('h', strikes)], [voice.v, 2, strikesOn('v', strikes)]];
  const nSlots = acc.length;
  const dt = 1 / sampleRate;
  for (let k = 0; k < N; k++) {
    let u = 0;
    for (const [o, , ff] of pols) {
      const { J, pr, pi, zr, zi } = o;
      for (const { gr, gi, profile, pos } of ff) if (pos + k < profile.length) HIT.push([gr, gi, profile[pos + k]]);
      const rqr = o.rqr; const rqi = o.rqi;
      for (let n = 0; n < J; n++) {
        const r = zr[n]; const i = zi[n];
        let nr = pr[n] * r - pi[n] * i;
        let ni = pr[n] * i + pi[n] * r;
        for (let h = 0; h < HIT.length; h++) { nr += HIT[h][0][n] * HIT[h][2]; ni += HIT[h][1][n] * HIT[h][2]; }
        zr[n] = nr; zi[n] = ni;
        if (pk) u += rqr[n] * nr - rqi[n] * ni;
      }
      HIT.length = 0;
    }
    // pick state machine
    let f = 0;
    let ft = 0; // friction across the push direction
    let fr = 0; // rub force (and the impact) along the rub direction
    let frt = 0; // friction across the rub direction
    const n = pk ? pk.n++ : -1;
    if (n >= 0 && pk.phase !== 'done' && pk.stop) {
      // apoyando: a free pick of mass m hits the string and is slowed by the contact only
      const t = n * dt;
      const s = pk.s;
      if (pk.phase === 'approach' && s > u) pk.phase = 'push';
      if (pk.phase === 'push') {
        f = pk.k * Math.max(s - u, 0);
        if (s <= u || t > 0.02) { pk.phase = 'done'; f = 0; }
      }
      pk.sd -= (f / pk.mass) * dt;
      pk.s += pk.sd * dt;
    } else if (n >= 0 && pk.phase !== 'done') {
      const t = n * dt;
      if (pk.rubS > 0 && pk.phase === 'approach') pk.phase = 'rub';
      if (pk.phase === 'rub') {
        fr = pk.rubF * (pk.rubA0 + (1 - pk.rubA0) * Math.min(t / pk.rubS, 1));
        if (t < pk.hitS && pk.hitJ > 0) fr += ((Math.PI * pk.hitJ) / (2 * pk.hitS)) * Math.sin((Math.PI * t) / pk.hitS);
        if (pk.rubNoise) frt = pk.kappaRub * fr * pk.rubNoise[Math.min(n, pk.rubNoise.length - 1)];
        if (t >= pk.rubS) { pk.phase = 'push'; pk.s0 = u; pk.t0 = t; pk.u0 = pk.fromPush ? u : 0; }
      } else if (pk.rubS > 0 && (pk.phase === 'push' || pk.phase === 'release')) {
        fr = pk.rubF;
        if (pk.phase === 'release') fr *= 0.5 * (1 + Math.cos((Math.PI * Math.min(pk.kr, pk.relN)) / pk.relN));
      }
      const s = pk.s0 + pk.speed * (t - pk.t0);
      if (pk.phase === 'approach' && s > u) pk.phase = 'push';
      if (pk.phase === 'push') {
        f = pk.k * Math.max(s - u, 0);
        if (pk.noise && f > 0) ft = pk.kappa * f * pk.noise[Math.min(n, pk.noise.length - 1)];
        if (u - pk.u0 >= pk.depth || t > 0.25) { pk.phase = 'release'; pk.f0 = f; pk.kr = 0; }
      } else if (pk.phase === 'release') {
        pk.kr++;
        f = pk.f0 * 0.5 * (1 + Math.cos((Math.PI * pk.kr) / pk.relN));
        if (pk.kr >= pk.relN) { pk.phase = 'done'; f = 0; }
      }
    }
    for (const [o, off] of pols) {
      const { J, zr, zi } = o;
      if (f !== 0) {
        const gr = o.gr; const gi = o.gi;
        for (let j = 0; j < J; j++) { zr[j] += gr[j] * f; zi[j] += gi[j] * f; }
      }
      if (ft !== 0) {
        const gr = o.pgr; const gi = o.pgi;
        for (let j = 0; j < J; j++) { zr[j] += gr[j] * ft; zi[j] += gi[j] * ft; }
      }
      if (fr !== 0 || frt !== 0) {
        const c = fr * o.rd + frt * o.rp;
        const gr = o.u0r; const gi = o.u0i;
        for (let j = 0; j < J; j++) { zr[j] += gr[j] * c; zi[j] += gi[j] * c; }
      }
      if (n >= 0 && pk.c > 0 && pk.phase === 'rub') {
        const { rvr, rvi, u0r, u0i } = o;
        let v0 = 0;
        for (let j = 0; j < J; j++) v0 += rvr[j] * zr[j] - rvi[j] * zi[j];
        const fd = -o.cv * v0;
        for (let j = 0; j < J; j++) { zr[j] += u0r[j] * fd; zi[j] += u0i[j] * fd; }
      }
      if (frets && o === voice.v) fretStep(frets, zr, zi);
      for (let jj = 0; jj < nSlots; jj++) {
        const qr = o.qr[jj]; const qi = o.qi[jj]; const vr = o.vr[jj]; const vi = o.vi[jj];
        let y = 0; let v = 0;
        for (let j = 0; j < J; j++) {
          y += qr[j] * zr[j] - qi[j] * zi[j];
          v += vr[j] * zr[j] - vi[j] * zi[j];
        }
        acc[jj][off][k] += y;
        acc[jj][off + 1][k] += v;
      }
    }
  }
}

/** Bilinear (dF/dy, dF/dz) of a pickup table at (y, z), clamped to the grid. */
function tableGrad(T, y, z) {
  let fy = (y - T.y0) / T.dy;
  let fz = (z - T.z0) / T.dz;
  fy = Math.min(Math.max(fy, 0), T.ny - 1.000001);
  fz = Math.min(Math.max(fz, 0), T.nz - 1.000001);
  const iy = fy | 0; const iz = fz | 0; const ty = fy - iy; const tz = fz - iz;
  const i00 = iy * T.nz + iz; const i10 = i00 + T.nz;
  const lerp = (F) => F[i00] * (1 - ty) * (1 - tz) + F[i10] * ty * (1 - tz)
    + F[i00 + 1] * (1 - ty) * tz + F[i10 + 1] * ty * tz;
  return [lerp(T.Fy), lerp(T.Fz)];
}

// A worker owns one synth at a fixed rate. Worklets use their context's rate.
let sampleRate;
export class GuitarSynth {
  constructor(options, port, rate) {
    this.rateHz = sampleRate = rate;
    this.port = port;
    const { stringSet, scaleIn, fitted, layout, tables, params } = options.processorOptions;
    this.set = prepareStringSet(stringSet, scaleIn, fitted);
    this.action = options.processorOptions.action ?? null; // string heights for the fret contact
    this.layout = layout;
    this.tables = tables;
    this.params = { ...params };
    this.voices = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    this.muted = {}; // id -> { s, modes } (coupled modes of a string muted by the fretting hand)
    this.modes = new Map(); // "config|string:note" -> coupled modes of that note with the palm on it, or let go
    this.modesLast = new Map(); // "kind|string:note", "kind|string:fret" -> the last ones that arrived, whatever the setting
    this.stopPalm = false; // the palm stops the strings (note-off), until the next stroke
    this.pending = []; // [{ n, run }]: the later of the two hands of a note-off, n samples from now
    this.emf = new Float64Array(128);
    this.acc = [];
    this.biq = { x1: 0, x2: 0, x3: 0, y1: 0, y2: 0, y3: 0 };
    this.sinceSnap = 0;
    this.applyStructure();
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  applyStructure() {
    const p = this.params;
    this.slots = selectedSlots(this.layout, p.selector);
    this.acc = this.slots.map(() => [0, 1, 2, 3].map(() => new Float64Array(128)));
    const c = {
      L: p.inductanceH, R: p.resistanceOhm, Ccoil: p.coilPf * PF, Ccable: p.cablePf * PF, Rl: p.loadKohm * 1e3,
      k2: p.eddyK2 ?? 0, tau: (p.eddyTauUs ?? 0) * 1e-6,
    };
    this.coef = circuitFilter(equivalentCircuit(c, this.slots.length), sampleRate);
    // Rest position of each string in each slot's table frame. Heights: the layout's, scaled so that
    // the selected pickup nearest the bridge has p.heightBassMm on the bass side (its layout value by
    // default, so every slot then has its own); the table z is the string-axis height.
    const heightScale = p.heightBassMm / this.slots.at(-1).height_bass_mm;
    this.rest = {};
    for (let s = 1; s <= 6; s++) {
      this.rest[s] = this.slots.map((slot) => {
        const T = this.tables[slot.name].strings[s];
        const gap = slotHeight(slot, s) * heightScale;
        const y = T.y_rest + p.lateralOffsetMm * MM;
        const z = gap + T.string_radius;
        const g = tableGrad(T, y, z);
        return { T, y, z, gy: g[0], gz: g[1] };
      });
    }
    for (let s = 1; s <= 6; s++) for (const v of this.voices[s]) v.rebuild();
  }

  onMessage(m) {
    if (m.type === 'play') {
      this.score = m.song;
      this.elapsed = Math.floor(Math.max(0, (m.start || 0) - .4) * sampleRate);
      this.target = Math.floor((m.start || 0) * sampleRate);
      this.eventIndex = 0;
      while (this.score.events[this.eventIndex]?.t < this.elapsed/sampleRate) this.eventIndex++;
      this.paused = false;
      this.loop = m.loop;
      this.rate = m.rate || 1;
      this.last = 0;
      this.resetVoices();
      this.runId = m.runId;
    } else if (m.type === 'transport') {
      this.rate = m.rate;
      this.paused = m.paused;
      this.loop = m.loop;
    } else if (m.type === 'position') {
      this.offset = m.offset;
    } else if (m.type === 'cancel') {
      this.score = null;
      this.runId = undefined;
      this.elapsed = this.target = 0;
      this.resetVoices();
      Object.assign(this.params, m.params);
    } else if (m.type === 'palm') {
      if (this.params.muteOn !== m.on) {
        this.params.muteOn = m.on;
        this.rebuildContacts();
      }
    } else if (m.type === 'params') {
      Object.assign(this.params, m.params);
      this.applyStructure();
    } else if (m.type === 'instrument') {
      // new strings, scale and pickups: the old voices belong to another instrument
      this.set = prepareStringSet(m.stringSet, m.scaleIn, m.fitted);
      this.action = m.action ?? null;
      this.layout = m.layout;
      this.tables = m.tables;
      this.muted = {};
      this.modes.clear(); this.modesLast.clear();
      this.stopPalm = false; this.pending = [];
      for (let s = 1; s <= 6; s++) this.voices[s] = [];
      Object.assign(this.params, m.params);
      this.applyStructure();
    } else if (m.type === 'muted') {
      this.muted[m.id] = { s: m.s, modes: { L: this.set.scale, beta: m.beta, h: m.seg, v: m.seg } };
    } else if (m.type === 'modes') {
      const note = `${m.s}:${m.note}`;
      this.modes.set(`${m.cfg}|${note}`, m.modes);
      this.modesLast.set(`${m.kind}|${note}`, m.modes).set(`${m.kind}|${note.split('@')[0]}`, m.modes);
      if (m.cfg === this.params.contactCfg[m.kind][this.palm()]) {
        for (const v of this.voices[m.s]) if (!v.muted && v.lifted === (m.kind === 'lift') && v.note === m.note) v.rebuild();
      }
    } else if (m.type === 'modes-drop') {
      for (const key of m.keys) this.modes.delete(key);
    } else if (m.type === 'stroke') {
      this.pending = [];
      if (this.stopPalm) { // the hand leaves the strings to pick
        this.stopPalm = false;
        this.rebuildContacts();
      }
      for (const it of m.strings) {
        const key = it.muteId != null ? `m:${it.muteId}` : it.fret;
        if (typeof key === 'string' && !this.muted[it.muteId]) continue;
        const voice = this.voiceFor(it.s, key);
        voice.setPick({ ...m.pick, stop: it.stop, rubS: it.rubS, rubForceN: it.rubF, rubStart: it.rubStart, hitImpulseNs: it.hitJ,
          releaseS: it.releaseS, depth: it.depth },
          Math.round(it.delayS * sampleRate));
      }
    } else if (m.type === 'legato') {
      this.legato(m);
    } else if (m.type === 'strike') {
      for (const { string, fret, opts } of m.strings) this.voiceFor(string, fret).setStrike({ ...opts, patches: [[opts.x0, opts.x1]] });
    } else if (m.type === 'note-off') {
      // the two hands, m.rightDelayS apart
      const left = m.hands !== 'right'; const right = m.hands !== 'left';
      const d = left && right ? Math.round(m.rightDelayS * sampleRate) : 0;
      this.pending = [];
      if (d === 0) this.stopStrings(left, right, m);
      else {
        this.stopStrings(d > 0, d < 0, m);
        this.pending.push({ n: Math.abs(d), run: () => this.stopStrings(d < 0, d > 0, m) });
      }
    } else if (m.type === 'damp') {
      for (const s of m.strings) for (const v of this.voices[s]) v.stop();
    }
  }

  /** What the palm does: 'none', 'mute' (palm mute held) or 'stop' (pressed on the strings to stop them). */
  palm() {
    return this.stopPalm ? 'stop' : this.params.muteOn ? 'mute' : 'none';
  }

  /** Coupled modes of a note on string s with the palm as it is, kind 'fret', or 'lift' after it was let go;
   * the last ones known for it if these are not there yet, or null. */
  contactModes(kind, s, note) {
    const id = `${s}:${note}`;
    return this.modes.get(`${this.params.contactCfg[kind][this.palm()]}|${id}`)
      ?? this.modesLast.get(`${kind}|${id}`) ?? this.modesLast.get(`${kind}|${id.split('@')[0]}`) ?? null;
  }

  rebuildContacts() {
    for (let s = 1; s <= 6; s++) for (const v of this.voices[s]) if (!v.muted) v.rebuild();
  }

  /** The hands stop the sounding strings. Right: the palm lands (a strike, unless it was already on the
   * strings) and presses. Left: the fingers let the notes go but keep touching the strings (hand: null), or
   * three of them are thrown flat onto the strings from fret `hand` on (fingers: their strikes, per string). */
  stopStrings(left, right, { strikes, fingers = {}, hand = null }) {
    const landed = right && this.palm() === 'none';
    if (right) {
      this.stopPalm = true;
      if (!left) this.rebuildContacts();
    }
    for (let s = 1; s <= 6; s++) {
      const list = this.voices[s];
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        if (v.stopped || v.muted) continue;
        if (left && !v.lifted) {
          const note = hand === null ? v.note : `${v.note}@${hand}`;
          const modes = this.contactModes('lift', s, note);
          if (modes) {
            list[i] = new Voice(this, s, `l:${note}`, v);
            if (fingers[s]) list[i].setStrike({ ...fingers[s], patches: modes.fingers });
          } else v.stop(); // its modes are not computed yet
        } else if (left && right) v.rebuild();
        if (landed && strikes[s] && !list[i].stopped) list[i].setStrike({ ...strikes[s], patches: [[strikes[s].x0, strikes[s].x1]] });
      }
    }
  }

  /** The fretting hand takes string s from fret `from` to another one, without the pick: up, a finger comes down on it
   * (hammer), down, the finger that held it drags it and slips off (pull). Its motion goes on. */
  legato({ s, fret, from, hammer, pull }) {
    if (fret === from) return;
    this.pending = [];
    if (this.stopPalm) { // the hand that stopped the strings leaves them
      this.stopPalm = false;
      this.rebuildContacts();
    }
    const list = this.voices[s];
    const i = list.findLastIndex((v) => !v.stopped);
    const before = i < 0 ? null : list[i];
    const voice = new Voice(this, s, fret, before);
    const scale = this.set.scale;
    const height = heightOver(this.action, s, scale, Math.min(fret, from), Math.max(fret, from));
    if (fret > from) voice.hammerOn(height, ...(before && before.L > voice.L ? before.displacementAt(voice.L) : [0, 0]), hammer);
    else voice.pullOff(scale * 2 ** (-from / 12), height, pull);
    if (before) {
      list[i] = voice;
      if (before.pick) { // a pick on its way to the string, or on it, goes on
        voice.pick = { ...before.pick, x: Math.min(before.pick.x, 0.95 * voice.L) };
        voice.pickVectors();
      }
    } else list.push(voice);
  }

  /** The sounding voice of string s for this key (others on the string are stopped). */
  voiceFor(s, key) {
    const list = this.voices[s];
    let voice = null;
    for (const v of list) {
      if (v.stopped) continue;
      if (v.key === key) voice = v;
      else v.stop(); // another fret, or muted: the old note is damped by the finger
    }
    if (!voice) {
      voice = new Voice(this, s, key);
      list.push(voice);
    }
    while (list.length > MAX_VOICES_PER_STRING) list.splice(list.findIndex((v) => v !== voice), 1);
    return voice;
  }

  resetVoices() {
    this.pending = [];
    this.stopPalm = false;
    for (const list of Object.values(this.voices)) list.length = 0;
    for (const k in this.biq) this.biq[k] = 0;
  }

  advanceScore(count) {
    const {events,duration} = this.score;
    const t = this.elapsed / sampleRate;
    while (this.eventIndex < events.length && events[this.eventIndex].t <= t) {
      for (const m of events[this.eventIndex++].messages) {
        if (m.type === 'stroke') {
          m.pick.originalX ??= m.pick.xM;
          m.pick.xM = Math.max(.005, m.pick.originalX + (this.offset || 0));
          for (const {s,fret} of m.strings) if (fret !== null)
            this.port.postMessage({type:'note',string:s,fret,runId:this.runId});
        } else if (m.type === 'legato') {
          this.port.postMessage({type:'note',string:m.s,fret:m.fret,runId:this.runId});
        }
        this.onMessage(m);
      }
    }
    this.elapsed += count;
    if (t >= duration && this.loop) {
      this.elapsed = this.eventIndex = 0;
      this.resetVoices();
    } else if (t >= duration) {
      this.score = null;
      this.onMessage({type:'damp',strings:[1,2,3,4,5,6]});
      this.port.postMessage({type:'end',runId:this.runId});
    }
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const ch0 = out[0];
    if (this.paused) return true;
    // Reconstruct recent attacks after a seek, limiting work per audio quantum.
    if (this.score && this.elapsed < this.target) {
      for (let j=0; j<3 && this.elapsed<this.target; j++) {
        this.render(ch0, Math.min(ch0.length, this.target - this.elapsed));
      }
      ch0.fill(0);
      return true;
    }
    const stride = this.score ? Math.round(1/this.rate) : 1;
    const count = ch0.length / stride;
    this.render(ch0, count);
    if (stride > 1) {
      const last = ch0[count-1];
      for (let i=count-1;i>=0;i--) {
        const a = i ? ch0[i-1] : this.last;
        const b = ch0[i];
        for (let j=0;j<stride;j++) ch0[i*stride+j] = a + (b-a)*(j+1)/stride;
      }
      this.last = last;
    } else this.last = ch0[count-1];
    for (let ch=1;ch<out.length;ch++) out[ch].set(ch0);
    return true;
  }

  render(ch0, N) {
    if (this.score) this.advanceScore(N);
    const p = this.params;
    const emf = this.emf;
    emf.fill(0, 0, N);
    const nSlots = this.slots.length;
    if (this.pending.length) {
      const due = this.pending.filter((e) => e.n < N);
      this.pending = this.pending.filter((e) => e.n >= N);
      for (const e of this.pending) e.n -= N;
      for (const e of due) e.run();
    }

    for (let s = 1; s <= 6; s++) {
      const list = this.voices[s];
      if (list.length === 0) continue;
      for (const a of this.acc) for (const arr of a) arr.fill(0, 0, N);
      for (const v of list) v.run(N, this.acc);
      for (let j = 0; j < nSlots; j++) {
        const [yh, vh, yv, vv] = this.acc[j];
        const r = this.rest[s][j];
        if (!p.nonlinear) {
          for (let k = 0; k < N; k++) emf[k] -= (r.gy * vh[k] - r.gz * vv[k]) / nSlots;
          continue;
        }
        const T = r.T; const Fy = T.Fy; const Fz = T.Fz; const nz = T.nz;
        const ymax = T.ny - 1.000001; const zmax = T.nz - 1.000001;
        for (let k = 0; k < N; k++) {
          // bilinear lookup of dF/dy, dF/dz at the displaced string position (clamped)
          let fy = (r.y + yh[k] - T.y0) / T.dy;
          let fz = (r.z - yv[k] - T.z0) / T.dz;
          fy = fy < 0 ? 0 : fy > ymax ? ymax : fy;
          fz = fz < 0 ? 0 : fz > zmax ? zmax : fz;
          const iy = fy | 0; const iz = fz | 0; const ty = fy - iy; const tz = fz - iz;
          const i00 = iy * nz + iz; const i10 = i00 + nz;
          const w00 = (1 - ty) * (1 - tz); const w10 = ty * (1 - tz); const w01 = (1 - ty) * tz; const w11 = ty * tz;
          const gy = Fy[i00] * w00 + Fy[i10] * w10 + Fy[i00 + 1] * w01 + Fy[i10 + 1] * w11;
          const gz = Fz[i00] * w00 + Fz[i10] * w10 + Fz[i00 + 1] * w01 + Fz[i10 + 1] * w11;
          emf[k] -= (gy * vh[k] - gz * vv[k]) / nSlots;
        }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const v = list[i];
        if (!v.busy() && v.blockCount % 8 === 0 && v.amplitude() < 1e-10) list.splice(i, 1);
      }
    }

    const { b: cb, a: ca } = this.coef; // third order (second order when the eddy terms are 0)
    const st = this.biq;
    const g = p.outputGain;
    for (let k = 0; k < N; k++) {
      const x = emf[k];
      const y = cb[0] * x + cb[1] * st.x1 + cb[2] * st.x2 + cb[3] * st.x3 - ca[1] * st.y1 - ca[2] * st.y2 - ca[3] * st.y3;
      st.x3 = st.x2; st.x2 = st.x1; st.x1 = x; st.y3 = st.y2; st.y2 = st.y1; st.y1 = y;
      ch0[k] = y * g;
    }


    this.sinceSnap += ch0.length;
    if (this.sinceSnap >= SNAPSHOT_EVERY && !(this.elapsed < this.target)) {
      this.sinceSnap = 0;
      this.postSnapshot();
    }
    return true;
  }

  postSnapshot() {
    const strings = [];
    for (let s = 1; s <= 6; s++) {
      const list = this.voices[s];
      const v = list.find((x) => !x.stopped) ?? list[list.length - 1];
      if (!v) continue;
      strings.push({
        s, fret: v.fret, muted: v.muted, L: v.L, fretHits: v.frets ? v.frets.hits : 0, beta: Float32Array.from(v.beta), qh: v.modal(v.h), qv: v.modal(v.v),
      });
    }
    const voices = Object.values(this.voices).reduce((a, l) => a + l.length, 0);
    this.port.postMessage({ type: 'snapshot', strings, voices, runId:this.runId, t:this.elapsed/sampleRate });
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('guitar-processor', class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.synth = new GuitarSynth(options, this.port, globalThis.sampleRate);
    }
    process(inputs, outputs) { return this.synth.process(inputs, outputs); }
  });
}
