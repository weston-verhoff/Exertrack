import { supabase } from '../supabase/client';
import { fetchWorkoutOverview } from './workoutService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

it('keeps completed workouts visible when target columns have not migrated yet', async () => {
  const selections: string[] = [];
  (supabase.from as jest.Mock).mockImplementation(() => {
    let fields = '';
    let status = '';
    const query: any = {};
    query.select = jest.fn((value: string) => { fields = value; selections.push(value); return query; });
    query.eq = jest.fn((key: string, value: string) => { if (key === 'status') status = value; return query; });
    query.or = jest.fn(() => query);
    query.order = jest.fn(() => query);
    query.limit = jest.fn(() => query);
    query.then = (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => Promise.resolve(
      fields.includes('target_reps')
        ? { data: null, error: { message: 'column workout_sets.target_reps does not exist' }, count: null }
        : { data: status === 'completed' ? [{ id: 'completed-1', date: '2026-01-01', status: 'completed', workout_exercises: [] }] : [], error: null, count: status === 'completed' ? 1 : null }
    ).then(resolve, reject);
    return query;
  });

  const result = await fetchWorkoutOverview({ userId: 'user-1' });

  expect(result.error).toBeNull();
  expect(result.data?.completed.map(workout => workout.id)).toEqual(['completed-1']);
  expect(selections).toHaveLength(6);
  expect(selections.slice(3).every(fields => !fields.includes('target_reps'))).toBe(true);
});
