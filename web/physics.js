// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
import { eigNonsym } from './linalg.js';

export const INCH = 0.0254;
export const MM = 1e-3;
export const PF = 1e-12;
export const LB_PER_IN = 0.45359237 / 0.0254;

export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);
export const t60ToSigma = (t60) => (3 * Math.LN10) / t60;

function wavenumberSquared(mu, T, EI, omega) {
  const c2 = T / mu;
  const k2 = EI / mu;
  return (2 * omega * omega) / (c2 + Math.sqrt(c2 * c2 + 4 * k2 * omega * omega));
}

/** Combine string properties with optional loss and neck resonance profiles. */
export function prepareStringSet(raw, scaleIn = raw.scale_length_in, fitted = null) {
  const L = scaleIn * INCH;
  const E = raw.youngs_modulus_pa;
  const fHi = raw.t60_high_reference_hz;
  const strings = {};
  for (const s of raw.strings) {
    const mu = s.unit_weight_lb_per_in * LB_PER_IN;
    const d = s.core_diameter_in * INCH;
    const EI = ((s.bending_stiffness_scale ?? 1) * E * Math.PI * d ** 4) / 64;
    const f1 = midiToHz(s.midi);
    const b1 = Math.PI / L;
    const w1 = 2 * Math.PI * f1;
    const T = (mu * w1 * w1) / (b1 * b1) - EI * b1 * b1;
    const xiLo = wavenumberSquared(mu, T, EI, w1);
    const xiHi = wavenumberSquared(mu, T, EI, 2 * Math.PI * fHi);
    const sLo = t60ToSigma(s.t60_fundamental_s);
    const sHi = t60ToSigma(s.t60_high_s);
    const sigma1 = Math.max((sHi - sLo) / (xiHi - xiLo), 0);
    const sigma0 = Math.max(sLo - sigma1 * xiLo, 0);
    strings[s.index] = {
      index: s.index, name: s.name, midi: s.midi, kind: s.kind, gaugeIn: s.gauge_in,
      mu, EI, T, sigma0, sigma1, scale: L,
      partialLoss: partialLoss(fitted?.losses, s.index), neck: fitted?.neck?.resonances ?? null,
      B: (Math.PI ** 2 * EI) / (T * L * L),
    };
  }
  return { id: raw.id, scale: L, strings };
}

/** Fitted decay rates of one string, h's values, or null. */
function partialLoss(losses, index) {
  const s = losses?.strings.find((q) => q.index === index);
  if (!s) return null;
  const r = losses.vertical_damping;
  return { base: s.base_per_s / r, fretEnd: s.fret_end_per_s / r, high: s.high_per_s / r, corner: s.corner_hz };
}

/** h's decay rate of a partial at f [Hz]. */
function partialSigma(p, f, fret) {
  const x = f / p.corner;
  return p.base + (fret > 0 ? p.fretEnd * 2 ** (fret / 12) : 0) + (p.high * x ** 3) / (1 + x * x);
}

/**
 * First-order shift of v's partial at w by the neck resonances at the string's far end:
 * delta = i (T + EI b^2) / L * Y(w), frequency += Re, decay rate += Im
 * Returns [d omega, d sigma].
 */
export function neckShift(s, L, fret, b, w) {
  const c = (s.T + s.EI * b * b) / L;
  let dw = 0; let ds = 0;
  for (const r of s.neck) {
    const a = r.inv_mass_per_kg_by_fret;
    const i = Math.min(Math.floor(fret), a.length - 1);
    const m = a[i] + (fret - i) * ((a[i + 1] ?? a[i]) - a[i]);
    const wk = 2 * Math.PI * r.freq_hz;
    const re = wk * wk - w * w; const im = (w * wk) / r.q; // Y = i w m / (re + i im)
    const k = (c * w * m) / (re * re + im * im);
    dw -= k * re;
    ds += k * im;
  }
  return [dw, ds];
}

/**
 * Modes of string s fretted at `fret`, below fmax.
 * opts: { fitted: use the decay rates and neck resonance of the selected profile, sustain (T60 multiplier), detuneCents, vDamp, mute: {x0, x1, c} | null }
 *   mute: palm contact on [x0, x1] m from the saddle, viscous coefficient c [N s/m] per string, in
 *   the diagonal form; the demo uses it only until contactSegment is ready.
 * Returns arrays for both polarizations (h, v).
 */
export function modeTable(s, fret, fmax, opts = {}) {
  const sustain = opts.sustain ?? 1;
  const L = s.scale * 2 ** (-fret / 12);
  const betas = [];
  const omegas = [];
  for (let n = 1; ; n++) {
    const b = (n * Math.PI) / L;
    const w = Math.sqrt((s.T * b * b + s.EI * b ** 4) / s.mu);
    if (w >= 2 * Math.PI * fmax || n > 400) break;
    betas.push(b);
    omegas.push(w);
  }
  const M = betas.length;
  const beta = Float64Array.from(betas);
  const omega0 = Float64Array.from(omegas);
  const det = 2 ** ((opts.detuneCents ?? 0) / 1200);
  const vDamp = opts.vDamp ?? 1;
  const sigmaH = new Float64Array(M);
  const sigmaV = new Float64Array(M);
  const omegaV0 = new Float64Array(M);
  for (let n = 0; n < M; n++) {
    const base = (opts.fitted && s.partialLoss ? partialSigma(s.partialLoss, omega0[n] / (2 * Math.PI), fret)
      : s.sigma0 + s.sigma1 * beta[n] * beta[n]) / sustain;
    const extra = opts.mute ? (opts.mute.c * patchWeight(beta[n], opts.mute.x0, opts.mute.x1)) / (s.mu * L) : 0;
    sigmaH[n] = base + extra;
    sigmaV[n] = base * vDamp + extra;
    omegaV0[n] = omega0[n] * det;
    if (opts.fitted && s.neck) {
      const [dw, ds] = neckShift(s, L, fret, beta[n], omega0[n]);
      omegaV0[n] += dw;
      sigmaV[n] += ds;
    }
  }
  return { L, M, beta, h: { omega0, sigma: sigmaH }, v: { omega0: omegaV0, sigma: sigmaV } };
}

/** Mean of sin^2(beta x) over [x0, x1]; the point value when the patch has no width. */
export function patchWeight(beta, x0, x1) {
  const w = x1 - x0;
  if (w <= 1e-9) return Math.sin(beta * x0) ** 2;
  return 0.5 - (Math.sin(2 * beta * x1) - Math.sin(2 * beta * x0)) / (4 * beta * w);
}

/** Mean of sin(beta x) over [x0, x1]. */
export function patchMean(beta, x0, x1) {
  const w = x1 - x0;
  if (w <= 1e-9) return Math.sin(beta * x0);
  return (Math.cos(beta * x0) - Math.cos(beta * x1)) / (beta * w);
}

/** Palm strike force on one string [N] per sample: half-sine with impulse m v. */
export function strikeProfile(fs, speed, massKg = 0.01, durationS = 0.004) {
  const n = Math.max(Math.round(durationS * fs), 1);
  const peak = (Math.PI * massKg * speed) / (2 * durationS);
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) p[i] = peak * Math.sin((Math.PI * (i + 0.5)) / n);
  return p;
}

// ---------------------------------------------------------------- legato
/** How far the string, held at `held` (0 = open), runs above the crown of a higher fret [m]
 *. */
export function heightOver(action, s, L, held, fret) {
  return action ? fretClearances(action, s, L, held).gaps[fret - held - 1] ?? 0.5 * MM : 0.5 * MM;
}

/** Static modal force [N] per mode that holds the string in the shape with modal amplitudes `shape` [m]: the modes'
 * stiffnesses, M omega0^2, of a string of length L without the neck. */
export function holdingForce(spec, beta, L, shape) {
  return beta.map((b, n) => 0.5 * L * (spec.T * b * b + spec.EI * b ** 4) * shape[n]);
}

/** Hammer-on: the share of the way to the fret still to go, per sample. wayM: the way,
 * Z: the string's wave impedance; the finger pad (stiffness [N/m]) is soft, the fret stops the string at once. */
export function hammerDescent(fs, wayM, Z, speed, padStiffness) {
  const t0 = (2 * Z) / padStiffness;
  const way = Math.max(wayM, 1e-5);
  const p = [];
  for (let i = 0; ; i++) {
    const t = i / fs;
    const gone = (speed * (t - t0 * (1 - Math.exp(-t / t0)))) / way;
    if (gone >= 1) break;
    p.push(1 - gone);
  }
  p.push(0);
  return Float64Array.from(p);
}

/** Hammer-on: the straight string from the saddle to its displaced end (1 there), in the modes of the new, shorter
 * string; smooth: with Lanczos's factors, without the ripple of a series that stops. */
export function hammerShape(beta, L, smooth = true) {
  const N = beta.length + 1;
  return beta.map((b, i) => {
    const n = i + 1; const x = (Math.PI * n) / N;
    return (2 / (L * b)) * (n % 2 ? 1 : -1) * (smooth ? Math.sin(x) / x : 1);
  });
}

/** Pull-off: the string drawn out at x (1 there), straight to both ends, in the modes of the new, longer string
 *. */
export function pullShape(beta, L, x) {
  return beta.map((b) => ((2 / L) * Math.sin(b * x) * (1 / x + 1 / (L - x))) / (b * b));
}

/** Pull-off: the string slipping off the finger, 1 to 0. */
export function slipOff(fs, releaseS) {
  const n = Math.max(Math.round(releaseS * fs), 1);
  return Float64Array.from({ length: n + 1 }, (_, i) => 0.5 * (1 + Math.cos((Math.PI * i) / n)));
}

export function dampedOmega(omega0, sigma) {
  const w2 = omega0 * omega0 - sigma * sigma;
  return Math.sqrt(Math.max(w2, (1e-3 * omega0) ** 2));
}

/** Peak force giving static deflection `amp` at x (from the bridge) on an ideal string. */
export function pluckForce(T, L, x, amp) {
  return (amp * T * L) / (x * (L - x));
}

/** Raised-cosine push then quick release, normalised to peak 1. */
export function forceProfile(fs, contactS, releaseS) {
  const nc = Math.max(Math.round(contactS * fs), 1);
  const nr = Math.max(Math.round(releaseS * fs), 1);
  const p = new Float32Array(nc + nr);
  for (let i = 0; i < nc; i++) p[i] = 0.5 * (1 - Math.cos((Math.PI * i) / nc));
  for (let i = 0; i < nr; i++) p[nc + i] = 0.5 * (1 + Math.cos((Math.PI * i) / nr));
  return p;
}

export function slotPosition(slot, stringIndex) {
  const t = (6 - stringIndex) / 5;
  return (slot.position_bass_mm + (slot.position_treble_mm - slot.position_bass_mm) * t) * MM;
}

/** Frets under the vibrating part of a string held at `fret` (0 = open): positions from the
 * saddle [m] and clearances between the string at rest and each fret crown [m]. Straight strings
 * over a flat fingerboard. action: the instrument JSON's
 * "action" block (heights in mm at frets 1 and 12). */
export function fretClearances(action, s, L, fret = 0) {
  const h1 = action.string_height_mm_at_fret_1[s] * MM;
  const h12 = action.string_height_mm_at_fret_12[s] * MM;
  const x1 = L * 2 ** (-1 / 12); const x12 = L / 2;
  const slope = (h1 - h12) / (x1 - x12);
  const hs = h12 - slope * x12;
  const xs = []; const gaps = [];
  for (let k = fret + 1; k <= action.frets; k++) {
    const x = L * 2 ** (-k / 12);
    xs.push(x);
    gaps.push(fret === 0 ? hs + slope * x : hs * (1 - x / (L * 2 ** (-fret / 12))));
  }
  return { xs, gaps };
}

/** Pickup slots of a selector position. The last one, nearest the bridge, is the one whose bass-side
 * height the demo's height control sets; the others keep their proportion to it (layout data). */
export function selectedSlots(layout, selector) {
  const names = layout.selector[selector] ?? Object.values(layout.selector)[0];
  return names.map((n) => ({ name: n, ...layout.slots[n] }));
}

export function slotHeight(slot, stringIndex) {
  const t = (6 - stringIndex) / 5;
  return (slot.height_bass_mm + (slot.height_treble_mm - slot.height_bass_mm) * t) * MM;
}

/** Circuit params {L, R, Ccoil, Ccable, Rl, k2, tau}; n coils in parallel (k2, tau unchanged).
 * k2, tau: eddy-current losses as a shorted secondary. */
export function equivalentCircuit(c, n) {
  return { L: c.L / n, R: c.R / n, C: c.Ccoil * n + c.Ccable, Rl: c.Rl, k2: c.k2 ?? 0, tau: c.tau ?? 0 };
}

/** H(s) = b(s)/a(s), highest power first. Third order with eddy losses. */
export function circuitAnalog(eq) {
  const { L, R, C, Rl, k2, tau } = eq;
  if (!(k2 > 0 && tau > 0)) return { b: [0, 0, 1], a: [L * C, R * C + L / Rl, 1 + R / Rl] };
  return {
    b: [0, 0, tau, 1],
    a: [C * L * tau * (1 - k2), L * tau * (1 - k2) / Rl + C * (L + R * tau), tau + (L + R * tau) / Rl + R * C, 1 + R / Rl],
  };
}

export function circuitResonance(eq) {
  return 1 / (2 * Math.PI * Math.sqrt(eq.L * eq.C));
}

/** |H(j 2 pi f)| */
export function circuitMagnitude(eq, f) {
  const { b, a } = circuitAnalog(eq);
  const w = 2 * Math.PI * f;
  // polynomials in s = j w, highest power first
  const ev = (c) => {
    let re = 0, im = 0;
    for (let i = 0; i < c.length; i++) {
      const k = c.length - 1 - i; // power of s: (j w)^k
      const m = c[i] * w ** k;
      const r = k % 4;
      if (r === 0) re += m; else if (r === 1) im += m; else if (r === 2) re -= m; else im -= m;
    }
    return Math.hypot(re, im);
  };
  return ev(b) / ev(a);
}

/** Bilinear transform s = K (1 - z^-1)/(1 + z^-1), prewarped at the LC resonance.
 * Returns {b: [b0..b3], a: [1, a1, a2, a3]} in powers of z^-1 (zero-padded when second order). */
export function circuitFilter(eq, fs) {
  const { b, a } = circuitAnalog(eq);
  const w0 = 2 * Math.PI * Math.min(circuitResonance(eq), 0.45 * fs);
  const K = w0 / Math.tan(w0 / (2 * fs));
  const mul = (p, q) => { const r = new Array(p.length + q.length - 1).fill(0); p.forEach((x, i) => q.forEach((y, j) => { r[i + j] += x * y; })); return r; };
  const n = a.length - 1;
  const tr = (c) => {
    const out = [0, 0, 0, 0];
    for (let i = 0; i <= n; i++) {
      const k = n - i;
      let p = [1];
      for (let m = 0; m < k; m++) p = mul(p, [1, -1]);
      for (let m = 0; m < n - k; m++) p = mul(p, [1, 1]);
      for (let j = 0; j <= n; j++) out[j] += c[i] * K ** k * p[j];
    }
    return out;
  };
  const bz = tr(b), az = tr(a);
  return { b: bz.map((v) => v / az[0]), a: az.map((v) => v / az[0]) };
}

/** W_mn: mean of sin(b_m x) sin(b_n x) over [x0, x1]. */
export function overlapMatrix(beta, x0, x1) {
  const N = beta.length;
  const W = Array.from({ length: N }, () => new Float64Array(N));
  const w = x1 - x0;
  for (let m = 0; m < N; m++) {
    for (let n = 0; n < N; n++) {
      if (w <= 1e-12) { W[m][n] = Math.sin(beta[m] * x0) * Math.sin(beta[n] * x0); continue; }
      const a = beta[m] - beta[n];
      const b = beta[m] + beta[n];
      const prim = (x) => 0.5 * ((Math.abs(a) > 1e-12 ? Math.sin(a * x) / a : x) - Math.sin(b * x) / b);
      W[m][n] = (prim(x1) - prim(x0)) / w;
    }
  }
  return W;
}

/**
 * Modes coupled by viscous contacts (for contacts without
 * mass and spring). contacts: [{x0, x1, c}]. The state matrix of M q'' + C q' + K q = b f has
 * eigenvalues lam_j; the kept ones (one per conjugate pair, all real ones) come with weights
 * wt (2 or 1) and eigenvectors V (N x J, complex, flattened). M, C and K are symmetric, so with
 * v^T (2 lam M + C) v = 1 the same V gives everything:
 *   eta_j' = lam_j eta_j + sum_n V_nj b_n f,   q = Re(wt V eta),   q' = Re(wt lam V eta),
 *   eta_j = sum_n V_nj (M q'_n - K_n q_n / lam_j)   (K is diagonal without springs)
 */
export function coupledSegment(sigma, omega0, beta, contacts, modalMass) {
  const N = beta.length;
  const n2 = 2 * N;
  const A = Array.from({ length: n2 }, () => new Float64Array(n2));
  for (let i = 0; i < N; i++) {
    A[i][N + i] = omega0[i]; // state [omega0 q, q']: entries of one size, for the QR's accuracy
    A[N + i][i] = -omega0[i];
    A[N + i][N + i] = -2 * sigma[i];
  }
  for (const ct of contacts) {
    const W = overlapMatrix(beta, ct.x0, ct.x1);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) A[N + i][N + j] -= (ct.c * W[i][j]) / modalMass;
  }
  const { d, e, V } = eigNonsym(A);
  let maxAbs = 0;
  for (let j = 0; j < n2; j++) maxAbs = Math.max(maxAbs, Math.hypot(d[j], e[j]));
  const tol = 1e-9 * maxAbs;
  const keep = [];
  for (let j = 0; j < n2; j++) if (e[j] >= -tol) keep.push(j);
  const J = keep.length;
  const out = {
    N, J, modalMass, K: Float64Array.from(omega0, (w) => modalMass * w * w),
    lamRe: new Float64Array(J), lamIm: new Float64Array(J), wt: new Float64Array(J),
    Vr: new Float64Array(N * J), Vi: new Float64Array(N * J),
  };
  keep.forEach((j, c) => {
    const pair = e[j] > tol; // eigenvector V[:, j] + i V[:, j + 1]
    const lr = d[j]; const li = pair ? e[j] : 0;
    out.lamRe[c] = lr; out.lamIm[c] = li; out.wt[c] = pair ? 2 : 1;
    // g = v^T (2 lam M + C) v = M (lam v^T v - v^T diag(omega0^2) v / lam), since C v = -(lam M + K / lam) v
    let ar = 0; let ai = 0; let br = 0; let bi = 0;
    for (let n = 0; n < N; n++) {
      const k = omega0[n] * omega0[n];
      const x = V[n][j]; const y = pair ? V[n][j + 1] : 0; // omega0 q
      const sr = (x * x - y * y) / k; const si = (2 * x * y) / k;
      ar += sr; ai += si; br += k * sr; bi += k * si;
    }
    const l2 = lr * lr + li * li;
    const gr = modalMass * (lr * ar - li * ai - (br * lr + bi * li) / l2);
    const gi = modalMass * (lr * ai + li * ar - (bi * lr - br * li) / l2);
    // 1 / sqrt(g)
    const m = Math.hypot(gr, gi);
    const sr = Math.sqrt((m + gr) / 2); const si = Math.sign(gi || 1) * Math.sqrt(Math.max(m - gr, 0) / 2);
    const cr = sr / m; const ci = -si / m;
    for (let n = 0; n < N; n++) {
      const x = V[n][j] / omega0[n]; const y = pair ? V[n][j + 1] / omega0[n] : 0;
      out.Vr[n * J + c] = x * cr - y * ci;
      out.Vi[n * J + c] = x * ci + y * cr;
    }
  });
  return out;
}

/** sum_n phi_n V_nj of a coupled segment: the input vector of a modal force phi, and with
 * the weights wt (and lam) the readout of the displacement (and velocity). Returns [re, im]. */
export function projectSegment(seg, phi) {
  const { N, J, Vr, Vi } = seg;
  const re = new Float64Array(J); const im = new Float64Array(J);
  for (let n = 0; n < N; n++) {
    const p = phi[n]; const b = n * J;
    for (let j = 0; j < J; j++) { re[j] += p * Vr[b + j]; im[j] += p * Vi[b + j]; }
  }
  return [re, im];
}

/** Contact centre of a finger in fret space `fret` of an open string. */
export function fretSpaceCentre(L, fret) {
  if (fret <= 0) return L - 0.012;
  return 0.5 * (L * 2 ** (-(fret - 1) / 12) + L * 2 ** (-fret / 12));
}

/** The fingers on the open string after letting a note at `fret` go: one just behind the fret wire, or in
 * fret space openFret for an open string, and one in each fret space of extraFrets. */
export function liftContacts(L, fret, { c, behind, width, openFret, extraFrets = [] }) {
  const x = fret > 0 ? L * 2 ** (-fret / 12) + behind : fretSpaceCentre(L, openFret);
  return [x, ...extraFrets.map((f) => fretSpaceCentre(L, f))].map((xi) => ({ x0: xi - width / 2, x1: xi + width / 2, c }));
}

/**
 * Fields on [0, xEnd] given in the modes sin(betaFrom x), expressed in the modes sin(betaTo x) of a string
 * of length lengthTo: a fretted string (length xEnd) becomes the open one, or a string is
 * stopped at a higher fret (xEnd = lengthTo).
 */
export function carryOver(fields, betaFrom, betaTo, lengthTo, xEnd) {
  const sf = betaFrom.map((b) => Math.sin(b * xEnd)); const cf = betaFrom.map((b) => Math.cos(b * xEnd));
  const out = fields.map(() => new Float64Array(betaTo.length));
  for (let m = 0; m < betaTo.length; m++) {
    const bt = betaTo[m]; const st = Math.sin(bt * xEnd); const ct = Math.cos(bt * xEnd);
    for (let n = 0; n < betaFrom.length; n++) {
      const a = bt - betaFrom[n]; const b = bt + betaFrom[n];
      const d = st * cf[n]; const e = ct * sf[n]; // sin(a xEnd) = d - e, sin(b xEnd) = d + e
      const P = ((Math.abs(a) > 1e-12 ? (d - e) / a : xEnd) - (d + e) / b) / lengthTo;
      for (let k = 0; k < fields.length; k++) out[k][m] += P * fields[k][n];
    }
  }
  return out;
}

/**
 * A string with viscous contacts on it (the palm, a finger after a note-off): both polarizations coupled by
 * them. opts: modeTable's; contacts: [{x0, x1, c}] on
 * this string; fretXs: positions of the frets under the string, whose projections (v) are prepared here
 * because the audio thread has no time for them. Takes some 50 ms: solver.js runs it off the UI thread.
 */
export function contactSegment(spec, fret, fmax, opts, contacts, fretXs = []) {
  const tab = modeTable(spec, fret, fmax, { ...opts, mute: null });
  const M = 0.5 * spec.mu * tab.L;
  const h = coupledSegment(tab.h.sigma, tab.h.omega0, tab.beta, contacts, M);
  const v = coupledSegment(tab.v.sigma, tab.v.omega0, tab.beta, contacts, M);
  const J = v.J;
  const fretRe = new Float64Array(fretXs.length * J); const fretIm = new Float64Array(fretXs.length * J);
  fretXs.forEach((x, k) => {
    const [re, im] = projectSegment(v, tab.beta.map((b) => Math.sin(b * x)));
    fretRe.set(re, k * J); fretIm.set(im, k * J);
  });
  return { L: tab.L, beta: tab.beta, h, v, fretRe, fretIm };
}
