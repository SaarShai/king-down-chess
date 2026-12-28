import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { figureOf, handleProblem, lookAlike, newHandleProblem, ICONS, playerArt } from './profile';

describe('online profile rules', () => {
  it('accepts plain handles: 3 to 20 characters, a letter first, a letter or a digit last', () => {
    for (const good of ['ann', 'bob-2', 'queen_of_mud', 'a'.repeat(20), 'images', 'gmail-fan', 'mode-x', 'grape'])
      expect(handleProblem(good), good).toBeNull();
    for (const bad of ['ab', 'a'.repeat(21), 'Ann', '1ann', 'ann-', 'ann_', 'an n', 'ann!', 'ánn'])
      expect(handleProblem(bad), bad).toMatch(/^Use 3 to 20 characters/);
  });

  it('refuses chess titles, staff words and slurs, also with digits for letters', () => {
    for (const title of ['gm_bob', 'im-ann', 'bob_wgm', 'fm-x9', 'wim']) expect(handleProblem(title), title).toMatch(/chess title/);
    for (const blocked of ['admin', 'the-admin1', 'kingdown-help', 'mod', 'top-mod', 'staff_ann', 'king-moderator', 'fuck-it', 'f_u_c_k', 'n1gg4', 'h1tler'])
      expect(handleProblem(blocked), blocked).toBe('This handle is not available.');
  });

  it('a new name carries no phone number, no contact and no sexual word; an old one stays valid for a search', () => {
    for (const bad of ['call-07700900123', 'ann-12345']) { expect(newHandleProblem(bad), bad).toBe('Use at most 4 digits.'); expect(handleProblem(bad), bad).toBeNull(); }
    for (const bad of ['send-nudes', 'n-u-d-e-s', 's3x-now', 'my-whatsapp', 'snapchat-me', 'kys-ann', 'kill-yourself', 'snap-jake-99', 'sendnude', 'my-insta']) expect(newHandleProblem(bad), bad).toBe('This handle is not available.');
    for (const bad of ['jake-2009', 'ann2012']) expect(newHandleProblem(bad), bad).toBe('Do not use a year of birth.');
    for (const good of ['ann', 'jake-1999', 'snapdragon', 'ann-2027', 'essex-fan', 'middlesex', 'denuded', 'peacock', 'cocktail', 'brave-ogre-42', 'titan', 'dickens', 'thorny-rose', 'suicide-king']) expect(newHandleProblem(good), good).toBeNull();
    for (const bad of ['ab', 'admin', 'gm_bob']) expect(newHandleProblem(bad), bad).toBe(handleProblem(bad));
  });

  it('a new name carries no rude word, in five languages and with digits for letters; a player who has one keeps it', () => {
    for (const bad of ['shithead', 'bitch', 'wanker', 'bastard', 'pedo', 'fvck', 'puta', 'scheisse', 'b1tch', 'sh1t', 'big-pedo', 'p-u-t-a', 'el-cabron', 'top_wanker', 'arsch-loch']) {
      expect(newHandleProblem(bad), bad).toBe('This handle is not available.');
      expect(handleProblem(bad), bad).toBeNull();
    }
    for (const good of ['torpedo', 'pedometer', 'reputation', 'push-it', 'wash-it', 'finish-it', 'swank-fan', 'salamander', 'fukuoka', 'pussycat', 'cassette', 'classic', 'sussex-king']) expect(newHandleProblem(good), good).toBeNull();
  });
  it('gives names that look the same the same form', () => {
    for (const [a, b] of [['bob-x', 'bob_x'], ['bobx', 'bob-x'], ['bill', 'bi11'], ['bill', 'b1ll'], ['bob', 'b0b']]) expect(lookAlike(a), `${a} ${b}`).toBe(lookAlike(b));
    expect(new Set(['bob', 'bob-2', 'bobby', 'ann', 'brave-ogre-42', 'brave-ogre-24'].map(lookAlike)).size).toBe(6);
  });

  it('gives each preset icon a picture that exists', () => {
    expect(Object.keys(ICONS).length).toBeGreaterThanOrEqual(12);
    for (const [key, path] of Object.entries(ICONS)) {
      expect(key).toMatch(/^[a-z0-9-]{1,40}$/); // the database check on profiles.icon
      expect(existsSync(`public/${path}`), path).toBe(true);
    }
  });

  it('has one square picture of at most 256 pixels for each figure, and no other file beside them', async () => {
    expect(readdirSync('public/ui/players').sort()).toEqual(Object.keys(ICONS).map(icon => `${icon}.webp`).sort());
    for (const icon of Object.keys(ICONS) as (keyof typeof ICONS)[]) {
      const { width, height } = await sharp(`public${playerArt(icon)}`).metadata();
      expect(width, icon).toBe(height); expect(width, icon).toBeLessThanOrEqual(256);
    }
  });

  it('gives each player a figure: the chosen one, else the one in the name, else one that the name always gives', () => {
    expect(figureOf('frost', 'brave-ogre-42')).toBe('frost');
    expect(figureOf(null, 'brave-ogre-42')).toBe('ogre');
    expect(figureOf('no-such-figure', 'swift_archer')).toBe('archer');
    expect(figureOf('constructor', 'toString-ann')).toBe(figureOf(null, 'toString-ann'));
    expect(figureOf(null, null)).toBe('pawn');
    expect(figureOf(null, 'Deleted player')).toBe('pawn');
    const names = Array.from({ length: 400 }, (_, i) => `ann-${i}`), figures = names.map(name => figureOf(null, name));
    expect(names.map(name => figureOf(undefined, name))).toEqual(figures);
    expect(new Set(figures)).toEqual(new Set(Object.keys(ICONS)));
  });

  // Owner, 26 December 2026: "Pixel figures only". The sign-in service still sends us the address of a photo.
  it('no page and no answer of the server reads the photo of a sign-in account', () => {
    const files = readdirSync('src', { recursive: true }).map(String).filter(file => /\.(ts|js|html)$/.test(file) && !/\.test\.|fixtures/.test(file));
    expect(files.length).toBeGreaterThan(400);
    for (const file of files) {
      const text = readFileSync(`src/${file}`, 'utf8');
      expect(text, file).not.toMatch(/\.avatar\b|avatar_url|user_avatar|googleusercontent|githubusercontent|fbsbx|fbcdn/);
      // What the sign-in service tells about a person is read in one place, and that place takes the name only.
      if (file === 'account/account.ts') expect(text).not.toMatch(/[.['"](?:picture|avatar)|\b(?:picture|avatar)\w*\b[^{}\n]*\}\s*=/i);
      else if (file !== 'interface/play/scenes.ts') expect(text, file).not.toMatch(/user_metadata/);
      for (const [, value] of text.matchAll(/\bavatar\??\s*:\s*([^,;}\n]+)/g)) expect(value.trim(), file).toMatch(/^(null|string \| null)$/);
    }
  });
});
