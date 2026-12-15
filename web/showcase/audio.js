// SIM 'EM ALL · 2026-12-14 20:15 JST · Codex (GPT-6)
// Two independent channels through a preamp, a tone circuit and a speaker EQ.
'use strict';
export function createRig(ctx, dest = ctx.destination) {
  const input = ctx.createGain();
  // Match the live pickup bus to the input level of the listening chain.
  input.gain.value = .07;
  const drive = ctx.createGain();
  const cascade = ctx.createGain();
  const trim = ctx.createGain();
  const master = ctx.createGain();

  function eq(type, frequency, gain = 0, q = 1) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.gain.value = gain;
    f.Q.value = q;
    return f;
  }
  // Lowpass and highpass use Q in dB in Web Audio.
  const hp = hz => eq('highpass', hz, 0, -3);
  const lp = hz => eq('lowpass', hz, 0, -3);
  const peak = (hz, db, q) => eq('peaking', hz, db, q);
  function shaper(fn, oversample) {
    const stage = ctx.createWaveShaper();
    stage.curve = Float32Array.from({length: 8193}, (_, i) => fn(i / 4096 - 1));
    stage.oversample = oversample;
    return stage;
  }
  function branch(source, ...nodes) {
    for (const node of nodes) {
      source.connect(node);
      source = node;
    }
    return source;
  }
  // Both paths stay active, so toggling an effect is a short crossfade.
  function bypass(source, effect) {
    const mix = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
    branch(source, dry, mix);
    branch(effect, wet, mix);
    return {mix, dry: dry.gain, wet: wet.gain};
  }

  const tone = eq('highshelf', 1750);
  const head = bypass(input, branch(input,
    hp(145), eq('lowshelf', 340, -7.5), peak(1450, 4.5, .8), drive,
    shaper(x => Math.tanh(4.7*x + .12) - Math.tanh(.12), '4x'),
    hp(92), lp(6800), cascade,
    shaper(x => Math.tanh(3.3*x), '4x'),
    hp(34), eq('lowshelf', 145, 8.5), peak(680, -4.5, .9), tone, lp(8800), trim
  ));
  const speaker = bypass(head.mix, branch(head.mix,
    hp(68), peak(103, 4, 1.8), peak(220, -2, 1.5), peak(410, 1.4, 2.2),
    peak(750, -2.4, 1.7), peak(1180, 1.5, 2.4), peak(1950, -3.7, 3.6),
    peak(2720, 2, 3), peak(3440, -3.5, 4), peak(4350, 2.2, 2.3),
    lp(5300), lp(4750), lp(5850)
  ));
  // The direct path is linear up to the source peak. A soft knee only handles
  // overload from the driven signal, filter ringing or hot input.
  const safety = shaper(x => {
    const v = Math.abs(x);
    return v <= .90 ? x : Math.sign(x) * (.90 + .06 * Math.tanh((v - .90)/.06));
  }, 'none');
  branch(speaker.mix, master, safety, dest);

  const defaults = {gain: .58, tone: .54, level: .70, amp: true, cab: true};
  const state = {...defaults};
  let initialized = false;
  function set(params = {}) {
    for (const key of Object.keys(defaults)) {
      if (typeof defaults[key] === 'boolean') {
        if (typeof params[key] === 'boolean') state[key] = params[key];
      } else if (Number.isFinite(params[key])) {
        state[key] = Math.max(0, Math.min(1, params[key]));
      }
    }
    const t = ctx.currentTime;
    function change(param, target) {
      if (!initialized || t === 0) param.value = target;
      else param.setTargetAtTime(target, t, .006);
    }
    for (const [stage, on] of [[head, state.amp], [speaker, state.cab]]) {
      change(stage.wet, on ? 1 : 0);
      change(stage.dry, on ? 0 : 1);
    }
    change(drive.gain, .40 * 2 ** (6.6 * state.gain));
    change(cascade.gain, .68 + 1.60 * state.gain);
    change(trim.gain, .215 + .24 * (1 - state.gain) ** 2);
    change(tone.gain, 16 * (state.tone - .5));
    change(master.gain, state.level);
    initialized = true;
  }
  set();
  return {input, set};
};
