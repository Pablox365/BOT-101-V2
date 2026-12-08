import { expect, it } from 'vitest';

import { parseSpokenNumber as p } from '../spoken';

it('entiende números cantados', () => {
  expect(p('77')).toBe(77);
  expect(p('el setenta y siete')).toBe(77);
  expect(p('¡Sale el 15!')).toBe(15);
  expect(p('ochenta y nueve')).toBe(89);
  expect(p('veintidós')).toBe(22);
  expect(p('noventa')).toBe(90);
  expect(p('uno')).toBe(1);
  expect(p('una más vamos')).toBe(null);
  expect(p('el 3 no, el 30')).toBe(30);
  expect(p('hola')).toBe(null);
  expect(p('95')).toBe(null);
});
