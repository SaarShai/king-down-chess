import type { KingName } from '../../rules/rules';

/** When a king talks: a match starts or ends, never in the middle. `home` adds to `start` on his own board. `crownWon` is a crown you keep on the shelf, not a king who gave up. */
export type KingMoment = 'home' | 'start' | 'winsMate' | 'winsTime' | 'winsResign' | 'losesMate' | 'losesAhead' | 'crownWon' | 'draw';

/** The words of the six kings, chosen by the owner; Stratus is the Sky King and Mud the Earth King. A moment without a line stays silent. */
export const KING_WORDS: Record<KingName, Partial<Record<KingMoment, readonly string[]>>> = {
  Shadow: {
    home: ['I covered the moon. I missed a bit.', 'Someone left the moon on.', 'Please sit. If you can find a chair.'],
    start: ['Good evening. It is always evening.', 'I will come to you. Leave the light off.'],
    winsMate: ['Shh. The dark is asleep.', 'You did not see me. Nobody does.'],
    winsTime: ['I cannot see the clock in here.'],
    winsResign: ['Good idea. It was getting late.'],
    losesMate: ['Fine. Open the curtains.', 'I never saw it. It is dark in here.'],
    losesAhead: ['I was winning! Who found the lamp?'],
    crownWon: ['It is in here somewhere.'],
    draw: ['Nobody wins. Everyone, back to bed.'],
  },
  Frost: {
    home: ['Have some soup. I cut you a slice.', 'The lake is thick. I think.', 'I love a good fire. Across the lake.'],
    start: ['I will wait here. Dress warmly.', 'I was warm once. I did not like it.'],
    winsMate: ['Stay there. You make a nice statue.', 'Do not clap. Hands are warm.'],
    winsTime: ['Mine is frozen.'],
    winsResign: ['Close the door. Warm air comes in.'],
    losesMate: ['Watch your feet. I am water now.', 'I am not crying. I am melting.'],
    losesAhead: ['I was winning! Now I am sweating. Bad.'],
    crownWon: ['It will stick to your fingers.'],
    draw: ['Nobody wins. Nothing moves. Lovely.'],
  },
  Flame: {
    home: ['This is my calm place. Mind the lava.', 'I am very calm. The volcano is not.'],
    start: ['I made you tea. The kettle melted.'],
    winsMate: ['I am pleased. My medals are melting.'],
    winsTime: ['The ashes are still ticking.'],
    winsResign: ['A pity. I was just getting warm.'],
    losesMate: ['I will be in the fireplace.', 'I would shake hands. You need yours.'],
    losesAhead: ['I was winning. Then the smoke cleared.'],
    crownWon: ['It melted a little. Still good.'],
    draw: ['Nobody wins. At least we made sparks.'],
  },
  Spirit: {
    home: ['The gate is for guests. I use the wall.', 'Let me take your coat. There it goes.'],
    start: ['I was already here. For 300 years.'],
    winsMate: ['I would clap, but it makes no sound.', 'You look a little pale. Welcome.'],
    winsResign: ['May I stay? I haunt this chair.'],
    losesMate: ['I have been through worse. And walls.', 'Must I die again? I had plans.'],
    losesAhead: ['I was winning. Then you saw me.'],
    draw: ['Nobody wins. I can wait. I have time.'],
  },
  Stratus: {
    home: ['The view is lovely. I asked.', 'My castle floats. Nobody asked me.'],
    start: ['Is it high here? Do not tell me.', 'I will stay near the ground. I hope.'],
    winsMate: ['I looked down! Never again!', 'I won? It all looks so small.'],
    winsTime: ['Everything floats away up here.'],
    winsResign: ['Good. Can someone pull me down?'],
    losesMate: ['Finally. I can come down.', 'Sorry. I was holding on to a cloud.'],
    losesAhead: ['I was winning! Then I opened my eyes.'],
    crownWon: ['Wait! Without it, I float higher!'],
    draw: ['Nobody wins. Nobody falls. Good.'],
  },
  Mud: {
    home: ['I took a nap. They built a mill.', 'Have a seat. That rock is my knee.'],
    start: ['I am a mountain. This is me running.'],
    winsMate: ['I hardly moved.'],
    winsTime: ['I count winters. It is easier.'],
    winsResign: ['Oh. I was still saying hello.'],
    losesMate: ['You moved me. Nobody moves me.'],
    losesAhead: ['I was winning. I will rumble tomorrow.'],
    crownWon: ['Something grows on it already.'],
    draw: ['Nobody wins. Even a boulder needs rest.'],
  },
};

const KEY = 'kingdown.kingWords.v1';
/** One line by chance, never the same twice in a row. The last line of each king and moment stays on the device. */
export function kingSays(king: KingName, moment: Exclude<KingMoment, 'home'>, atHome = false, random: () => number = Math.random): string | undefined {
  const words = KING_WORDS[king], lines = [...(moment === 'start' && atHome ? words.home ?? [] : []), ...(words[moment] ?? [])];
  let last: Record<string, unknown> = {};
  try { const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (kept && typeof kept === 'object') last = kept as typeof last; } catch { /* no storage: chance alone */ }
  const key = `${king} ${moment}`, open = lines.length > 1 ? lines.filter(line => line !== last[key]) : lines;
  const line = open[Math.floor(random() * open.length)];
  if (line) try { localStorage.setItem(KEY, JSON.stringify({ ...last, [key]: line })); } catch { /* the next line may repeat */ }
  return line;
}
