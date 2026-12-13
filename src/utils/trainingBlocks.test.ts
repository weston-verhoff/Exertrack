import { addDays, blockProgress, blockStatus, conflictingBlock, daysBetween, emaAt, nextAvailableBlockStart, plannedWeightAt, projectedWeight, signedRate, TrainingBlock } from './trainingBlocks';
import { fromStoredKilograms, toStoredKilograms } from './weightTracking';

const block = (start_date: string, planned_end_date: string): TrainingBlock => ({
  id: start_date, user_id: 'owner', name: start_date, phase: 'mass_gaining', start_date, planned_end_date,
  effective_end_date: null, template_snapshots: [], priority_muscles: [], planning_notes: '', retrospective_notes: '',
  weekly_rate_kg: null, starting_weight_kg: null, anchor_source: null, created_at: '', updated_at: '', segments: [],
});

test('dates are inclusive and statuses follow local date keys', () => {
  const first = block('2026-01-01', '2026-02-25');
  expect(blockStatus(first, '2025-12-31')).toBe('upcoming');
  expect(blockStatus(first, '2026-01-01')).toBe('active');
  expect(blockStatus(first, '2026-02-25')).toBe('active');
  expect(blockStatus(first, '2026-02-26')).toBe('completed');
  expect(blockProgress(first, '2026-01-01')).toBe(2);
  expect(blockProgress(first, '2026-03-01')).toBe(100);
  expect(blockStatus({ ...first, effective_end_date: '2026-01-15' }, '2026-01-16')).toBe('ended_early');
});

test('overlaps are rejected while consecutive blocks and gaps are allowed', () => {
  const first = block('2026-01-01', '2026-01-28');
  expect(conflictingBlock([first], '2026-01-28', '2026-02-20')).toBe(first);
  expect(conflictingBlock([first], '2026-01-29', '2026-02-20')).toBeUndefined();
  expect(conflictingBlock([first], '2026-02-01', '2026-02-20')).toBeUndefined();
  expect(conflictingBlock([first], '2026-01-01', '2026-01-28', first.id)).toBeUndefined();
  expect(nextAvailableBlockStart([first], '2026-01-20', 14)).toBe('2026-01-29');
});

test('trajectory segments preserve the previous plan across a reset', () => {
  const original = { id: '1', block_id: 'b', anchor_date: '2026-01-01', anchor_weight_kg: 80, rate_kg_per_week: .2, end_date: '2026-01-14', created_at: '1' };
  const reset = { ...original, id: '2', anchor_date: '2026-01-15', anchor_weight_kg: 81, end_date: '2026-02-25', created_at: '2' };
  expect(plannedWeightAt([original, reset], '2026-01-08')).toBeCloseTo(80.2);
  expect(plannedWeightAt([original, reset], '2026-01-15')).toBe(81);
  expect(plannedWeightAt([original, reset], '2026-03-01')).toBeNull();
  expect(daysBetween('2026-01-01', addDays('2026-01-01', 56))).toBe(56);
  expect(projectedWeight({ anchor_date: '2026-01-01', anchor_weight_kg: 170, rate_kg_per_week: .25 }, '2026-02-26')).toBe(172);
});

test('phase sets the direction and weight units round trip', () => {
  expect(signedRate('fat_loss', .25)).toBe(-.25);
  expect(signedRate('maintenance', .25)).toBe(0);
  expect(signedRate('mass_gaining', .25)).toBe(.25);
  expect(fromStoredKilograms(toStoredKilograms(170, 'imperial'), 'imperial')).toBeCloseTo(170, 2);
});

test('historical EMA uses only measurements on or before the anchor date', () => {
  const entries = [
    { id: 'a', user_id: 'u', weight_kg: 80, weighed_on: '2026-01-01', created_at: '2026-01-01' },
    { id: 'b', user_id: 'u', weight_kg: 90, weighed_on: '2026-01-10', created_at: '2026-01-10' },
  ];
  expect(emaAt(entries, '2025-12-31')).toBeNull();
  expect(emaAt(entries, '2026-01-01')).toBe(80);
  expect(emaAt(entries, '2026-01-08')).toBe(80);
  expect(emaAt(entries, '2026-01-10')).toBeGreaterThan(80);
});
