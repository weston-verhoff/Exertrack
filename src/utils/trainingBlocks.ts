import { getTimeAwareEma } from './chartAnalytics';
import type { WeightEntry } from '../services/weightService';

export type BlockPhase = 'fat_loss' | 'maintenance' | 'mass_gaining';
export type BlockStatus = 'upcoming' | 'active' | 'completed' | 'ended_early';
export type AnchorSource = 'manual' | 'ema';

export interface TrajectorySegment {
  id: string;
  block_id: string;
  anchor_date: string;
  anchor_weight_kg: number;
  rate_kg_per_week: number;
  end_date: string;
  superseded_at?: string | null;
  created_at: string;
}

export interface TemplateSnapshot { id: string; name: string; group_id?: string | null; group_name?: string | null }

export interface TrainingBlock {
  id: string;
  user_id: string;
  name: string;
  phase: BlockPhase;
  start_date: string;
  planned_end_date: string;
  effective_end_date: string | null;
  template_snapshots: TemplateSnapshot[];
  priority_muscles: string[];
  planning_notes: string;
  retrospective_notes: string;
  weekly_rate_kg: number | null;
  starting_weight_kg: number | null;
  anchor_source: AnchorSource | null;
  created_at: string;
  updated_at: string;
  segments: TrajectorySegment[];
}

const day = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;
export const daysBetween = (from: string, to: string) => day(to) - day(from);
export const addDays = (date: string, count: number) => new Date((day(date) + count) * 86400000).toISOString().slice(0, 10);
export const effectiveEnd = (block: Pick<TrainingBlock, 'effective_end_date' | 'planned_end_date'>) => block.effective_end_date ?? block.planned_end_date;
export const blockStatus = (block: Pick<TrainingBlock, 'start_date' | 'planned_end_date' | 'effective_end_date'>, today: string): BlockStatus => {
  if (block.effective_end_date) return 'ended_early';
  if (today < block.start_date) return 'upcoming';
  if (today > block.planned_end_date) return 'completed';
  return 'active';
};
export const blockProgress = (block: TrainingBlock, today: string) =>
  Math.max(0, Math.min(100, Math.round(100 * (daysBetween(block.start_date, today) + 1) / (daysBetween(block.start_date, block.planned_end_date) + 1))));
export const conflictingBlock = (blocks: TrainingBlock[], start: string, end: string, exceptId?: string) =>
  blocks.find(block => block.id !== exceptId && start <= effectiveEnd(block) && block.start_date <= end);
export const nextAvailableBlockStart = (blocks: TrainingBlock[], earliest: string, durationDays = 56) => {
  let start = earliest;
  let conflict = conflictingBlock(blocks, start, addDays(start, durationDays - 1));
  while (conflict) {
    start = addDays(effectiveEnd(conflict), 1);
    conflict = conflictingBlock(blocks, start, addDays(start, durationDays - 1));
  }
  return start;
};
export const signedRate = (phase: BlockPhase, magnitudeKg: number | null) =>
  magnitudeKg === null ? null : phase === 'fat_loss' ? -Math.abs(magnitudeKg) : phase === 'mass_gaining' ? Math.abs(magnitudeKg) : 0;
export const projectedWeight = (segment: Pick<TrajectorySegment, 'anchor_date' | 'anchor_weight_kg' | 'rate_kg_per_week'>, date: string) =>
  segment.anchor_weight_kg + segment.rate_kg_per_week * daysBetween(segment.anchor_date, date) / 7;
export const plannedWeightAt = (segments: TrajectorySegment[], date: string): number | null => {
  const segment = [...segments].filter(item => !item.superseded_at).sort((a, b) => b.anchor_date.localeCompare(a.anchor_date) || b.created_at.localeCompare(a.created_at))
    .find(item => item.anchor_date <= date && date <= item.end_date);
  return segment ? projectedWeight(segment, date) : null;
};
export const emaAt = (entries: WeightEntry[], date: string): number | null => {
  const latest = new Map<string, WeightEntry>();
  entries.filter(entry => entry.weighed_on <= date).sort((a, b) => a.weighed_on.localeCompare(b.weighed_on) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .forEach(entry => latest.set(entry.weighed_on, entry));
  const values = Array.from(latest.values()).map(entry => ({ date: entry.weighed_on, value: entry.weight_kg }));
  const ema = getTimeAwareEma(values);
  return ema?.[ema.length - 1] ?? null;
};
export const trajectoryPoints = (segment: TrajectorySegment, end = segment.end_date) => {
  const last = end < segment.end_date ? end : segment.end_date;
  const points: Array<{ date: string; weight_kg: number }> = [];
  for (let date = segment.anchor_date; date <= last; date = addDays(date, 1)) points.push({ date, weight_kg: projectedWeight(segment, date) });
  return points;
};
