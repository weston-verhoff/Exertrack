import { ExportWorkout } from '../services/workoutExportService';
import { WorkoutSet } from '../types/workout';
import { formatDuration, paceSecondsPerUnit, speedPerHour } from './cardio';
import { workoutNotesToText } from './workoutNotes';
import { addDays, effectiveEnd, TrainingBlock } from './trainingBlocks';

export type WorkoutExportScope = 'all' | 'past' | 'this-week' | '2-weeks' | 'planned' | 'custom-range' | 'training-block' | 'selected';

const formatWorkoutDate = (dateString: string) => {
  const [yearValue, monthValue, dayValue] = dateString.split('-').map(Number);

  if (!yearValue || !monthValue || !dayValue) {
    return dateString;
  }

  const date = new Date(yearValue, monthValue - 1, dayValue);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const shortYear = String(yearValue).slice(-2);

  return `${weekday} (${monthValue}/${dayValue}/${shortYear})`;
};

const formatSetLine = (set: WorkoutSet, index: number) => {
  const setNumber = set.set_number ?? index + 1;
  const weight = Number(set.weight ?? 0);
  const reps = Number(set.reps ?? 0);

  return `Set ${setNumber}: ${weight}lbs for ${reps} reps | ${formatCompletionStatus(set)}`;
};

const formatWorkoutStatus = (status?: string) => {
  if (!status) return '';
  return `${status.charAt(0).toUpperCase()}${status.slice(1).toLowerCase()}`;
};

const formatCompletionStatus = (set: WorkoutSet) =>
  set.completed ? 'Completed' : 'Not completed';

const formatCardioLine = (set: WorkoutSet, index: number) => {
  const parts = [`Segment ${set.set_number ?? index + 1}: ${formatDuration(set.duration_seconds)}`];
  if (set.distance_value != null && set.distance_unit) parts.push(`${set.distance_value} ${set.distance_unit}`);
  if (set.calories != null) parts.push(`${set.calories} cal`);
  const pace = paceSecondsPerUnit(set.duration_seconds, set.distance_value);
  const speed = speedPerHour(set.duration_seconds, set.distance_value);
  if (pace != null && set.distance_unit) parts.push(`${formatDuration(pace)}/${set.distance_unit}`);
  if (speed != null && set.distance_unit) parts.push(`${speed.toFixed(2)} ${set.distance_unit}/h`);
  parts.push(formatCompletionStatus(set));
  return parts.join(' | ');
};

export const formatWorkoutsAsText = (workouts: ExportWorkout[]) =>
  workouts
    .map(workout => {
      const status = formatWorkoutStatus(workout.status);
      const lines = [
        `${formatWorkoutDate(workout.date)}${status ? ` (${status})` : ''}`,
      ];

      const noteText = workoutNotesToText(workout.notes);
      if (noteText.trim()) {
        lines.push('Notes:');
        noteText.split('\n').forEach(line => lines.push(`| ${line}`));
        lines.push('End Notes');
      }

      workout.workout_exercises.forEach(workoutExercise => {
        lines.push(workoutExercise.exercise?.name ?? 'Unknown Exercise');
        workoutExercise.workout_sets.forEach((set, index) => {
          lines.push(workoutExercise.exercise?.exercise_type === 'cardio' ? formatCardioLine(set, index) : formatSetLine(set, index));
        });
      });

      return lines.join('\n');
    })
    .join('\n\n');

export const downloadTextFile = ({
  content,
  filename,
}: {
  content: string;
  filename: string;
}) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const getLocalDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export const subtractCalendarDays = (date: Date, days: number) => {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - days);
  return getLocalDateKey(result);
};

const isPastWorkout = (workout: ExportWorkout, today: string) =>
  workout.date < today || (workout.date === today && workout.status === 'completed');

export const filterWorkoutsForExport = ({
  workouts,
  scope,
  today = new Date(),
  weekStart,
  startDate,
  endDate,
  selectedIds,
}: {
  workouts: ExportWorkout[];
  scope: WorkoutExportScope;
  today?: Date;
  weekStart?: string;
  startDate?: string;
  endDate?: string;
  selectedIds?: Iterable<string>;
}) => {
  const todayKey = getLocalDateKey(today);
  const pastWorkouts = workouts.filter(workout => isPastWorkout(workout, todayKey));

  switch (scope) {
    case 'all':
      return workouts;
    case 'planned':
      return workouts.filter(workout => workout.status === 'scheduled');
    case 'past':
      return pastWorkouts;
    case 'this-week':
      if (!weekStart) return [];
      return workouts.filter(workout => workout.status !== 'canceled' && workout.date >= weekStart && workout.date <= addDays(weekStart, 6));
    case '2-weeks':
      return pastWorkouts.filter(workout => workout.date >= subtractCalendarDays(today, 14));
    case 'custom-range':
      if (!startDate || !endDate) return [];
      return workouts.filter(workout => workout.date >= startDate && workout.date <= endDate);
    case 'training-block':
      if (!startDate || !endDate) return [];
      return workouts.filter(workout => workout.status !== 'canceled' && workout.date >= startDate && workout.date <= endDate);
    case 'selected': {
      const ids = new Set(selectedIds ?? []);
      return workouts.filter(workout => ids.has(workout.id));
    }
  }
};

const EXPORT_SCOPE_FILENAMES: Record<WorkoutExportScope, string> = {
  all: 'all',
  past: 'all-past',
  'this-week': 'this-week',
  '2-weeks': '2-weeks',
  planned: 'planned',
  'custom-range': 'custom-range',
  'training-block': 'training-block',
  selected: 'selected',
};

export const buildTrainingBlockExportFilename = (block: Pick<TrainingBlock, 'name' | 'start_date' | 'planned_end_date' | 'effective_end_date'>) => {
  const name = block.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'block';
  return `iwynfitness-block-${name}-${block.start_date}-to-${effectiveEnd(block)}.txt`;
};

export const buildWorkoutExportFilename = (
  scope: WorkoutExportScope = 'all',
  today = new Date(),
  range?: { startDate: string; endDate: string }
) => {
  const date = getLocalDateKey(today);

  const scopeLabel = scope === 'custom-range' && range
    ? `${range.startDate}-to-${range.endDate}`
    : EXPORT_SCOPE_FILENAMES[scope];
  return `iwynfitness-workouts-${scopeLabel}-${date}.txt`;
};
