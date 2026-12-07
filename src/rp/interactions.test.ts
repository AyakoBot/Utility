import assert from 'node:assert/strict';
import { test } from 'node:test';

import { interactions, RPMood } from './interactions.js';

const selectCap = 25;
const pickable = interactions.filter((c) => c.users && !c.aliasOf);

test('exactly the pickable actions carry a mood', () => {
 interactions.forEach((c) => assert.equal(Boolean(c.mood), pickable.includes(c), c.name));
});

test('each mood fits one select menu', () => {
 Object.values(RPMood).forEach((mood) => {
  const count = pickable.filter((c) => c.mood === mood).length;
  assert.ok(count > 0 && count <= selectCap, `${mood}: ${count}`);
 });
});

test('every reply button names an action', () => {
 const names = new Set(interactions.map((c) => c.name));
 interactions.forEach((c) =>
  (c.buttons ?? []).forEach((b) => assert.ok(names.has(b), `${c.name} -> ${b}`)),
 );
});

test('no action offers more than three reply buttons', () => {
 interactions.forEach((c) => assert.ok((c.buttons ?? []).length <= 3, c.name));
});
