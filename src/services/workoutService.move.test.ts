import { moveWorkouts } from './workoutService';
import { supabase } from '../supabase/client';

jest.mock('../supabase/client', () => ({
  supabase: { from: jest.fn() },
}));

describe('moveWorkouts', () => {
  beforeEach(() => jest.clearAllMocks());

  it('updates only the current user’s workouts and reports a partial save', async () => {
    const queries: Array<{ update: jest.Mock; eq: jest.Mock; select: jest.Mock }> = [];
    jest.mocked(supabase.from).mockImplementation(() => {
      const query = {
        update: jest.fn(),
        eq: jest.fn(),
        select: jest.fn(),
      };
      query.update.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.select.mockImplementation(() => Promise.resolve(queries.length === 1
        ? { data: [{ id: 'first', date: '2026-10-30' }], error: null }
        : { data: [], error: null }));
      queries.push(query);
      return query as any;
    });

    const result = await moveWorkouts([
      { id: 'first', date: '2026-10-30' },
      { id: 'second', date: '2026-11-02' },
    ], 'user-1');

    expect(result).toEqual({
      data: [{ id: 'first', date: '2026-10-30' }],
      error: 'Some selected workouts could not be moved.',
    });
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(queries[0].update).toHaveBeenCalledWith({ date: '2026-10-30' });
    expect(queries[0].eq).toHaveBeenNthCalledWith(1, 'user_id', 'user-1');
    expect(queries[0].eq).toHaveBeenNthCalledWith(2, 'id', 'first');
    expect(queries[1].eq).toHaveBeenNthCalledWith(2, 'id', 'second');
  });
});
