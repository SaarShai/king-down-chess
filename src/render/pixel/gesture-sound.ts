import { FrameSounds, prepareCue } from './frame-sound';

const sets = [1, 2, 3] as const;

/** The recording has separate sounds at the hand, in flight and at the fold.
 * The other player's card is already moving when it first appears. */
export class CardSounds {
  private next = 0;
  private lifted?: typeof sets[number];
  private readonly hand = new FrameSounds();
  private readonly air = new FrameSounds();
  warm() {
    const take = sets[this.next % sets.length];
    for (const part of ['take', 'flight', 'edge'] as const) void prepareCue(`card-d-${part}-${take}`);
  }
  lift() {
    this.hand.stop();
    this.lifted = sets[this.next++ % sets.length];
    this.hand.gesture(`card-d-take-${this.lifted}`);
    this.warm();
  }
  flight(his: boolean) {
    const take = !his && this.lifted || sets[this.next++ % sets.length];
    this.lifted = undefined;
    this.air.stop();
    this.air.gesture(`card-d-flight-${take}`);
    this.warm();
    let folded = false;
    return {
      fold: () => {
        if (!folded) this.air.gesture(`card-d-edge-${take}`);
        folded = true;
      },
      cancel: () => { folded = true; this.stop(); },
    };
  }
  stop() {
    this.lifted = undefined;
    this.hand.stop();
    this.air.stop();
  }
}

/** Distance is measured in gaps between adjacent clock stops. A tap or
 * keyboard change has just a seat. A drag can pass a socket before release. */
export class ClockSounds {
  private readonly pawn = new FrameSounds();
  private next = 0;
  private lifted = false;
  private crossed = false;
  warm() {
    const take = sets[this.next % sets.length];
    void prepareCue(`clock-c-lift-${take}`);
    void prepareCue(`clock-c-seat-${take}`);
    void prepareCue('clock-c-cross-2');
  }
  slide(distance: number) {
    if (!this.lifted && distance > .05) {
      this.lifted = true;
      this.pawn.gesture(`clock-c-lift-${sets[this.next % sets.length]}`);
    }
    if (!this.crossed && distance > 1.1) {
      this.crossed = true;
      this.pawn.gesture('clock-c-cross-2');
    }
  }
  release(changed: boolean) {
    this.pawn.settle();
    this.lifted = this.crossed = false;
    if (!changed) return;
    this.pawn.gesture(`clock-c-seat-${sets[this.next++ % sets.length]}`);
    this.warm();
  }
}
