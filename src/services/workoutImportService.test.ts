import { saveImportedWorkout } from './workoutImportService';
import { createWorkoutFromBuilder, fetchWorkoutById } from './workoutService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));
jest.mock('./workoutService', () => ({
  createWorkoutFromBuilder: jest.fn(),
  fetchWorkoutById: jest.fn(),
}));

test('saves imported plain text notes with the new workout', async () => {
  jest.mocked(createWorkoutFromBuilder).mockResolvedValue({ data: { id: 'new-workout' }, error: null });
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: null, error: null });

  const saved = await saveImportedWorkout({
    id: 'import-1',
    date: '2026-10-12',
    notes: 'Felt strong\n- Add weight',
    exercises: [{
      id: 'import-exercise-1', exercise_id: 'bench', name: 'Bench Press',
      exercise_type: 'strength', order: 0,
      sets: [{ set_number: 1, reps: 8, weight: 125 }],
    }],
  }, 'user-1');

  expect(createWorkoutFromBuilder).toHaveBeenCalledWith(expect.objectContaining({
    userId: 'user-1',
    notes: 'Felt strong\n- Add weight',
  }));
  expect(saved.notes).toBe('Felt strong\n- Add weight');
});
