import { supabase } from '../supabase/client';
import { fetchTrainingBlocks, saveTrainingBlock, resetBlockTrajectory, deleteTrainingBlock } from './trainingBlockService';

jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn(), rpc: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

test('reads only the signed-in owner’s blocks and their persisted segments', async () => {
  const query: any = {};
  query.select = jest.fn(() => query);
  query.eq = jest.fn(() => query);
  query.order = jest.fn().mockResolvedValue({ data: [{ id: 'block', segments: [{ id: 'segment' }] }], error: null });
  (supabase.from as jest.Mock).mockReturnValue(query);
  const result = await fetchTrainingBlocks('user-1');
  expect(supabase.from).toHaveBeenCalledWith('training_blocks');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'user-1');
  expect(query.select.mock.calls[0][0]).toContain('training_block_segments');
  expect(result.data?.[0].segments[0].id).toBe('segment');
});

test('saves the full block through one transactional RPC', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: 'block-1', error: null });
  const payload: any = { name: 'Base', phase: 'maintenance', start_date: '2026-01-01', planned_end_date: '2026-02-01', template_snapshots: [{ id: 'template', name: 'Push' }], priority_muscles: ['Chest'], planning_notes: 'notes', retrospective_notes: '', weekly_rate_kg: 0, starting_weight_kg: 80, anchor_source: 'manual' };
  expect((await saveTrainingBlock(null, payload)).data).toBe('block-1');
  expect(supabase.rpc).toHaveBeenCalledWith('save_training_block', expect.objectContaining({ target_id: null, payload: expect.objectContaining(payload) }));
});

test('uses scoped RPCs for reset and deletion', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ error: null });
  await resetBlockTrajectory('block-1', 80, '2026-01-15');
  await deleteTrainingBlock('block-1');
  expect((supabase.rpc as jest.Mock).mock.calls.map(call => call[0])).toEqual(['reset_training_block_trajectory', 'delete_training_block']);
});
