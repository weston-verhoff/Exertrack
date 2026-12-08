import { supabase } from '../supabase/client';
import { saveWorkout } from './workoutService';

jest.mock('../supabase/client', () => ({
  supabase: { from: jest.fn() },
}));

describe('saveWorkout notes', () => {
  it.each(['Next time increase weight', ''])('saves workout notes, including an empty value', async notes => {
    const query: any = {};
    query.update = jest.fn(() => query);
    query.eq = jest.fn()
      .mockReturnValueOnce(query)
      .mockResolvedValueOnce({ error: null });
    (supabase.from as jest.Mock).mockReturnValue(query);

    const result = await saveWorkout({
      workoutId: 'workout-1',
      userId: 'user-1',
      exercises: [],
      notes,
    });

    expect(result.error).toBeNull();
    expect(supabase.from).toHaveBeenCalledWith('workouts');
    expect(query.update).toHaveBeenCalledWith({ notes });
    expect(query.eq).toHaveBeenNthCalledWith(1, 'id', 'workout-1');
    expect(query.eq).toHaveBeenNthCalledWith(2, 'user_id', 'user-1');
    (supabase.from as jest.Mock).mockClear();
  });
});
