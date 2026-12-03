import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultNuance } from '../src/constants.ts';
import {
  hasNuanceSettings,
  isNuanceActive,
  nuanceInstructions,
  nuancePromptPayload,
  nuanceStylePrompt,
  parseNuance,
  parseNuanceStyle,
} from '../src/lib/nuance.ts';

test('parseNuanceStyle keeps known styles and falls back to auto without throwing', () => {
  assert.equal(parseNuanceStyle('auto'), 'auto');
  assert.equal(parseNuanceStyle('spoken'), 'spoken');
  assert.equal(parseNuanceStyle('written'), 'written');
  for (const raw of [undefined, null, '', 'Spoken', 'casual', 1, true, {}, ['spoken'], Symbol('spoken')]) {
    assert.equal(parseNuanceStyle(raw), 'auto');
  }
});

test('parseNuance reads values saved before the style choice existed as auto', () => {
  const saved = { intimacy: 'friendly', stance: 'equal', moods: ['soft'], emotion: 'happy', decoration: 'none', paused: false };
  assert.deepEqual(parseNuance(saved), { ...saved, style: 'auto' });
  // Older shape: no stance/moods/paused, addEmoji instead of decoration.
  assert.deepEqual(parseNuance({ intimacy: 'polite', emotion: null, addEmoji: true }), {
    intimacy: 'polite',
    stance: 'equal',
    moods: [],
    emotion: null,
    decoration: 'emoji',
    style: 'auto',
    paused: false,
  });
});

test('parseNuance keeps a valid style and replaces an invalid one with auto', () => {
  assert.equal(parseNuance({ ...defaultNuance, style: 'written' })?.style, 'written');
  assert.equal(parseNuance({ ...defaultNuance, style: 'spoken' })?.style, 'spoken');
  assert.equal(parseNuance({ ...defaultNuance, style: 'shouted' })?.style, 'auto');
  assert.equal(parseNuance({ ...defaultNuance, style: 42 })?.style, 'auto');
  // The rest of the nuance survives a bad style.
  assert.equal(parseNuance({ ...defaultNuance, intimacy: 'formal', style: 'nope' })?.intimacy, 'formal');
});

test('parseNuance rejects non-objects and unknown relationships without throwing', () => {
  for (const raw of [null, undefined, 'written', 3, { style: 'written' }, { intimacy: 'boss', style: 'spoken' }]) {
    assert.equal(parseNuance(raw), null);
  }
});

test('the default nuance sends nothing, so auto style leaves the prompt unchanged', () => {
  assert.equal(defaultNuance.style, 'auto');
  assert.equal(hasNuanceSettings(defaultNuance), false);
  assert.equal(nuancePromptPayload(defaultNuance), undefined);
  assert.equal(nuanceStylePrompt('auto'), undefined);
  assert.equal(nuanceStylePrompt('unknown'), undefined);
});

test('a style alone counts as a nuance and reaches the prompt payload', () => {
  for (const style of ['spoken', 'written']) {
    const nuance = { ...defaultNuance, style };
    assert.equal(hasNuanceSettings(nuance), true);
    assert.equal(isNuanceActive(nuance), true);
    const payload = nuancePromptPayload(nuance);
    assert.equal(payload.style, nuanceStylePrompt(style));
    assert.equal(payload.relationship, undefined);
    assert.equal(payload.decoration, undefined);
  }
  assert.match(nuanceStylePrompt('spoken'), /^spoken language:/);
  assert.match(nuanceStylePrompt('spoken'), /contractions/);
  assert.match(nuanceStylePrompt('written'), /^written language:/);
  assert.match(nuanceStylePrompt('written'), /grammatical/);
});

test('style and relationship are sent as separate fields', () => {
  const payload = nuancePromptPayload({ ...defaultNuance, intimacy: 'formal', style: 'written' });
  assert.match(payload.relationship, /polite/);
  assert.match(payload.style, /^written language:/);
  // Payloads saved before style existed (no field at all) still work.
  const legacy = nuancePromptPayload({ intimacy: 'friendly', stance: 'equal', moods: [], emotion: null, decoration: 'none', paused: false });
  assert.equal(legacy.style, undefined);
});

test('a paused nuance sends no style', () => {
  const nuance = { ...defaultNuance, style: 'spoken', paused: true };
  assert.equal(hasNuanceSettings(nuance), true);
  assert.equal(nuancePromptPayload(nuance), undefined);
});

test('the shared instructions explain style as separate from politeness', () => {
  assert.match(nuanceInstructions, /"style"/);
  assert.match(nuanceInstructions, /separate axis from politeness/);
  assert.match(nuanceInstructions, /business document/);
  assert.match(nuanceInstructions, /Never add content that is not in the source/);
});
