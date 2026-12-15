import { supabase } from '../supabase/client';
import { fetchOtherInProgressWorkout } from './workoutService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

it('finds another active workout for the same user', async () => {
  const query: any = {};
  for (const method of ['select', 'eq', 'neq', 'order', 'limit']) query[method] = jest.fn(() => query);
  query.maybeSingle = jest.fn().mockResolvedValue({ data: { id: 'other-1', date: '2026-12-14' }, error: null });
  jest.mocked(supabase.from).mockReturnValue(query);

  const result = await fetchOtherInProgressWorkout({ userId: 'user-1', workoutId: 'workout-2' });

  expect(supabase.from).toHaveBeenCalledWith('workouts');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'user-1');
  expect(query.eq).toHaveBeenCalledWith('status', 'in_progress');
  expect(query.neq).toHaveBeenCalledWith('id', 'workout-2');
  expect(result).toEqual({ data: { id: 'other-1', date: '2026-12-14' }, error: null });
});
