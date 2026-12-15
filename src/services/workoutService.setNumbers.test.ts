import { supabase } from '../supabase/client';
import { renumberWorkoutSets } from './workoutService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

it('persists contiguous set numbers after an earlier set is removed', async () => {
  const eq = jest.fn().mockResolvedValue({ error: null });
  const update = jest.fn(() => ({ eq }));
  jest.mocked(supabase.from).mockReturnValue({ update } as any);

  const result = await renumberWorkoutSets([
    { id: 'set-2', set_number: 2 },
    { id: 'set-3', set_number: 3 },
  ]);

  expect(result.error).toBeNull();
  expect(update).toHaveBeenNthCalledWith(1, { set_number: 1 });
  expect(eq).toHaveBeenNthCalledWith(1, 'id', 'set-2');
  expect(update).toHaveBeenNthCalledWith(2, { set_number: 2 });
  expect(eq).toHaveBeenNthCalledWith(2, 'id', 'set-3');
});
