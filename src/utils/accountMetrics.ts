import { Weekday } from '../services/accountService';
import { WorkoutDetailSummary, WorkoutExerciseSummary } from '../services/workoutService';

const localDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getWeekStartDateKey = (startOfWeek: Weekday, today = new Date()) => {
  const weekStart = new Date(today);
  weekStart.setHours(0, 0, 0, 0);
  const offset = (weekStart.getDay() - startOfWeek + 7) % 7;
  weekStart.setDate(weekStart.getDate() - offset);
  return localDateKey(weekStart);
};

export const getStrengthSetCount = (exercise: WorkoutExerciseSummary) => {
  if (exercise.exercise.exercise_type !== 'strength') return 0;
  // Some legacy summaries have no set rows. Their exercise-level planned set
  // count is the only available evidence. Once rows exist, explicit false
  // always means incomplete, even when the workout was marked completed.
  return exercise.workout_sets?.filter(set => set.completed !== false).length ?? exercise.sets;
};

export const getWeeklySummary = (
  workouts: WorkoutDetailSummary[],
  weekStart: string
) => {
  const workoutsThisWeek = workouts.filter(workout => workout.date >= weekStart && (workout.status === undefined || workout.status === 'completed'));
  let strengthSets = 0;
  let cardioSeconds = 0;

  workoutsThisWeek.forEach(workout => {
    workout.workout_exercises.forEach(exercise => {
      if (exercise.exercise.exercise_type === 'strength') {
        strengthSets += getStrengthSetCount(exercise);
        return;
      }

      const segments: Array<{ duration_seconds?: number | null }> =
        exercise.workout_sets?.filter(set => set.completed !== false) ?? [exercise];
      cardioSeconds += segments.reduce(
        (total, segment) => total + Number(segment.duration_seconds ?? 0),
        0
      );
    });
  });

  return {
    workouts: workoutsThisWeek,
    strengthSets,
    cardioMinutes: Math.round(cardioSeconds / 60),
  };
};

export const getBlockTrainingOutcomes = (workouts: WorkoutDetailSummary[], start: string, end: string) => {
  const completed = workouts.filter(workout => workout.date >= start && workout.date <= end && (workout.status === undefined || workout.status === 'completed'));
  const muscleSets = new Map<string, number>();
  const strengthDays = new Set<string>();
  let strengthSets = 0;
  let cardioSeconds = 0;
  completed.forEach(workout => workout.workout_exercises.forEach(exercise => {
    if (exercise.exercise.exercise_type === 'strength') {
      const count = getStrengthSetCount(exercise);
      strengthSets += count;
      if (count) {
        strengthDays.add(workout.date);
        const muscle = exercise.exercise.target_muscle;
        muscleSets.set(muscle, (muscleSets.get(muscle) ?? 0) + count);
      }
    } else {
      const segments: Array<{ duration_seconds?: number | null }> = exercise.workout_sets?.filter(set => set.completed !== false) ?? [exercise];
      cardioSeconds += segments.reduce((sum, segment) => sum + Number(segment.duration_seconds ?? 0), 0);
    }
  }));
  return { strengthDays: strengthDays.size, strengthSets, cardioSeconds, muscleSets };
};
