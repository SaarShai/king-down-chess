// A silent browser for a check: no game sound reaches the speakers of the machine.
//   muteArgs(engine)        Launch args: '--mute-audio' for Chromium; WebKit has no such flag, so none.
//   silence(context)        An init script that runs before the page code, in every engine. Two guards:
//                           1. The `destination` of each live audio context gives the page a gain of 0 that is
//                              connected to the real destination (one gain for each context).
//                           2. A connect() to the real destination goes through that gain of 0.
//                           Each media element plays muted. window.__kdSilent counts each route.
//   assertSilent(page, at)  Fails when a connection reached the real destination outside the gain of 0, when a
//                           guard is gone, or when no sound went through the gain of 0 (so the proof is real).
// The page code still runs each sound call, so a check can still spy on the call.
import assert from 'node:assert/strict';

export const muteArgs = engine => engine === 'webkit' || engine === 'firefox' ? [] : ['--mute-audio'];

export function silence(context) {
  return context.addInitScript(() => {
    if (window.__kdSilent) return;
    const state = { zero: 0, leaks: 0, media: 0, getters: [], connect: null };
    Object.defineProperty(window, '__kdSilent', { value: state });
    const connect = AudioNode.prototype.connect;
    const quiet = new WeakMap(), zeroNodes = new WeakSet();
    const Destination = typeof AudioDestinationNode === 'function' ? AudioDestinationNode : null;
    const offline = ctx => typeof OfflineAudioContext === 'function' && ctx instanceof OfflineAudioContext;
    let realDestination = null;
    /** The gain of 0 of a live context, connected to its real destination. */
    const zeroOf = ctx => {
      let gain = quiet.get(ctx);
      if (!gain) {
        gain = ctx.createGain(); gain.gain.value = 0;
        connect.call(gain, realDestination(ctx));
        zeroNodes.add(gain); quiet.set(ctx, gain);
      }
      return gain;
    };
    // Guard 1: the destination getter, on each audio context prototype that owns one.
    const protos = new Set();
    for (const name of ['BaseAudioContext', 'AudioContext', 'webkitAudioContext']) {
      for (let p = typeof window[name] === 'function' ? window[name].prototype : null; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) protos.add(p);
    }
    const realGetters = new Map();
    for (const proto of protos) {
      const d = Object.getOwnPropertyDescriptor(proto, 'destination');
      if (!d?.get) continue;
      realGetters.set(proto, d.get);
      const get = function () {
        const real = d.get.call(this);
        if (offline(this)) return real; // an offline render never reaches the speakers
        return zeroOf(this);
      };
      Object.defineProperty(proto, 'destination', { ...d, get });
      state.getters.push(get);
    }
    realDestination = ctx => {
      for (let p = Object.getPrototypeOf(ctx); p; p = Object.getPrototypeOf(p)) if (realGetters.has(p)) return realGetters.get(p).call(ctx);
      throw new Error('silent: no destination getter');
    };
    // Guard 2: a connect() to the real destination (a node that the page got another way) goes through the gain of 0.
    const patched = function (target, ...rest) {
      let to = target;
      if (Destination && target instanceof Destination && !zeroNodes.has(this) && !offline(target.context)) to = zeroOf(target.context);
      if (to && zeroNodes.has(to)) state.zero++;
      else if (Destination && to instanceof Destination && !zeroNodes.has(this) && !offline(to.context)) state.leaks++;
      return connect.call(this, to, ...rest);
    };
    AudioNode.prototype.connect = patched;
    state.connect = patched;
    state.intact = () => AudioNode.prototype.connect === patched
      && [...realGetters.keys()].every((proto, i) => Object.getOwnPropertyDescriptor(proto, 'destination')?.get === state.getters[i]);
    // Media elements: muted at play(), and at each play event (an autoplay element does not call play()).
    const mute = el => { el.muted = true; el.volume = 0; state.media++; };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) { mute(this); return play.apply(this, args); };
    document.addEventListener('play', event => { if (event.target instanceof HTMLMediaElement) mute(event.target); }, true);
  });
}

/** The proof in the page: no connection reached the real destination outside the gain of 0, and sound went through it. */
export async function assertSilent(page, at) {
  const s = await page.evaluate(() => {
    const k = window.__kdSilent;
    return k ? { zero: k.zero, leaks: k.leaks, intact: k.intact(), getters: k.getters.length } : null;
  });
  assert.ok(s, `${at}: the silent guard is in the page`);
  assert.ok(s.getters > 0, `${at}: the destination getter is guarded`);
  assert.equal(s.intact, true, `${at}: the silent guards are still in place`);
  assert.equal(s.leaks, 0, `${at}: no connection reached the real audio destination outside the gain of 0`);
  assert.ok(s.zero > 0, `${at}: the sound went through the gain of 0 (a sound cue played)`);
  return s;
}
