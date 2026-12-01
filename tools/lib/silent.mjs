// A silent browser for a check: no game sound reaches the speakers of the machine.
//   muteArgs(engine)   Launch args: '--mute-audio' for Chromium; WebKit has no such flag, so none.
//   silence(context)   An init script that runs before the page code, in every engine: each Web Audio node that
//                      connects to the speakers goes through a gain of 0, and each media element plays muted.
// The page code still runs each sound call, so a check can still spy on the call.
export const muteArgs = engine => engine === 'webkit' || engine === 'firefox' ? [] : ['--mute-audio'];

export function silence(context) {
  return context.addInitScript(() => {
    const quiet = new WeakMap();
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target && typeof AudioDestinationNode !== 'undefined' && target instanceof AudioDestinationNode) {
        const ctx = target.context;
        let gain = quiet.get(ctx);
        if (!gain) { gain = ctx.createGain(); gain.gain.value = 0; connect.call(gain, target); quiet.set(ctx, gain); }
        return connect.call(this, gain, ...rest);
      }
      return connect.call(this, target, ...rest);
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) { this.muted = true; this.volume = 0; return play.apply(this, args); };
  });
}
