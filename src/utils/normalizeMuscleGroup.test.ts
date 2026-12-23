import { normalizeMuscleGroup } from './normalizeMuscleGroup';

it.each([
  ['biceps', 'Biceps'],
  ['BICEPS', 'Biceps'],
  ['  Biceps  ', 'Biceps'],
  ['Latissimus Dorsi', 'Latissimus dorsi'],
  ['  FOREARM   FLEXORS\t', 'Forearm flexors'],
  ['', ''],
])('normalizes %j to %j', (input, expected) => {
  expect(normalizeMuscleGroup(input)).toBe(expected);
  expect(normalizeMuscleGroup(expected)).toBe(expected);
});
