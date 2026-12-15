import { supabase } from '../supabase/client';
import { fetchPreviousExercisePerformance } from './workoutService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

it('retrieves completed actual sets for the latest eligible workout in one query', async () => {
  const query: any = {};
  for (const method of ['select', 'in', 'eq', 'lte']) query[method] = jest.fn(() => query);
  query.neq = jest.fn().mockResolvedValue({ data: [
    { exercise_id: 'bench', workout: { id: 'older', date: '2026-10-01' }, workout_sets: [{ set_number: 1, completed: true, reps: 5, weight: 100 }] },
    { exercise_id: 'bench', workout: { id: 'latest', date: '2026-11-01' }, workout_sets: [{ set_number: 2, completed: false, reps: 10, weight: 200 }, { set_number: 1, completed: true, reps: 6, weight: 110 }] },
    { exercise_id: 'run', workout: { id: 'running', date: '2026-10-20' }, workout_sets: [{ set_number: 1, completed: true, duration_seconds: 900, distance_value: 2, distance_unit: 'mi' }] },
  ], error: null });
  (supabase.from as jest.Mock).mockReturnValue(query);

  const result = await fetchPreviousExercisePerformance({ userId: 'user-1', workoutId: 'active', date: '2026-12-01', exerciseIds: ['bench', 'bench', 'run'] });

  expect(supabase.from).toHaveBeenCalledTimes(1);
  expect(query.in).toHaveBeenCalledWith('exercise_id', ['bench', 'run']);
  expect(query.eq).toHaveBeenCalledWith('workout.user_id', 'user-1');
  expect(query.eq).toHaveBeenCalledWith('workout.status', 'completed');
  expect(query.lte).toHaveBeenCalledWith('workout.date', '2026-12-01');
  expect(query.neq).toHaveBeenCalledWith('workout.id', 'active');
  expect(result.data?.bench).toEqual({ date: '2026-11-01', sets: [{ set_number: 1, completed: true, reps: 6, weight: 110 }] });
  expect(result.data?.run.sets[0].duration_seconds).toBe(900);
});
