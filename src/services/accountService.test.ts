import { getAccountSettings, updateCustomExercise } from './accountService';
import { supabase } from '../supabase/client';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

describe('account onboarding settings', () => {
  it('treats missing onboarding metadata as incomplete', () => {
    const settings = getAccountSettings({ user_metadata: {} } as any);
    expect(settings.onboardingCompleted).toBe(false);
  });

  it('recognizes completed onboarding metadata', () => {
    const settings = getAccountSettings({
      user_metadata: { onboarding_completed: true },
    } as any);
    expect(settings.onboardingCompleted).toBe(true);
  });
});

it('normalizes a custom exercise muscle group on update without changing its name', async () => {
  const query = {
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: { id: 'exercise-1', name: 'DB Curl', target_muscle: 'Biceps' }, error: null }),
  };
  (supabase.from as jest.Mock).mockReturnValue(query);
  await updateCustomExercise({
    userId: 'user-1',
    exercise: { id: 'exercise-1', name: 'DB Curl', target_muscle: '  BICEPS  ', exercise_type: 'strength', default_distance_unit: null, track_laps: false },
  });
  expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'DB Curl', target_muscle: 'Biceps' }));
});
