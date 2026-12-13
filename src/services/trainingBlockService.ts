import { supabase } from '../supabase/client';
import type { ServiceResult } from './workoutService';
import type { TrainingBlock } from '../utils/trainingBlocks';
import { getLocalDateKey } from '../utils/weightTracking';

const columns = 'id, user_id, name, phase, start_date, planned_end_date, effective_end_date, template_snapshots, priority_muscles, planning_notes, retrospective_notes, weekly_rate_kg, starting_weight_kg, anchor_source, created_at, updated_at, segments:training_block_segments(id, block_id, anchor_date, anchor_weight_kg, rate_kg_per_week, end_date, superseded_at, created_at)';

export async function fetchTrainingBlocks(userId: string): Promise<ServiceResult<TrainingBlock[]>> {
  const { data, error } = await supabase.from('training_blocks').select(columns).eq('user_id', userId).order('start_date', { ascending: false });
  return error ? { data: null, error: error.message } : { data: (data ?? []) as unknown as TrainingBlock[], error: null };
}

export type BlockPayload = Pick<TrainingBlock, 'name' | 'phase' | 'start_date' | 'planned_end_date' | 'template_snapshots' | 'priority_muscles' | 'planning_notes' | 'retrospective_notes' | 'weekly_rate_kg' | 'starting_weight_kg' | 'anchor_source'>;

export async function saveTrainingBlock(id: string | null, payload: BlockPayload): Promise<ServiceResult<string>> {
  const { data, error } = await supabase.rpc('save_training_block', { target_id: id, payload: { ...payload, effective_on: getLocalDateKey() } });
  return error ? { data: null, error: error.message } : { data: data as string, error: null };
}

export async function resetBlockTrajectory(id: string, weightKg: number, date: string): Promise<string | null> {
  const { error } = await supabase.rpc('reset_training_block_trajectory', { target_id: id, anchor_weight: weightKg, effective_on: date });
  return error?.message ?? null;
}

export async function endBlockEarly(id: string, date: string): Promise<string | null> {
  const { error } = await supabase.rpc('end_training_block_early', { target_id: id, effective_on: date });
  return error?.message ?? null;
}

export async function deleteTrainingBlock(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_training_block', { target_id: id });
  return error?.message ?? null;
}

export async function finalizeBlockAnchor(id: string, weightKg: number): Promise<string | null> {
  const { error } = await supabase.rpc('finalize_training_block_anchor', { target_id: id, anchor_weight: weightKg, effective_on: getLocalDateKey() });
  return error?.message ?? null;
}
