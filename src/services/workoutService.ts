import { supabase } from '../supabase/client';
import { DistanceUnit, Workout, WorkoutExercise, WorkoutSet } from '../types/workout';
import { BuilderExerciseConfig, BuilderWorkoutSet } from '../types/workoutBuilder';

export type ServiceResult<T> = {
  data: T | null;
  error: string | null;
};

export interface WorkoutWithTemplate extends Workout {
  template?: {
    name: string;
  } | null;
}

export interface WorkoutExerciseSummary {
  id?: string;
  sets: number;
  reps: number | null;
  weight: number | null;
  duration_seconds?: number | null;
  distance_value?: number | null;
  distance_unit?: DistanceUnit | null;
  calories?: number | null;
  workout_sets?: WorkoutSet[];
  notes?: string | null;
  exercise: {
    name: string;
    target_muscle: string;
    exercise_type: 'strength' | 'cardio';
    default_distance_unit?: DistanceUnit | null;
    track_laps?: boolean;
  };
}

export interface WorkoutDetailSummary {
  id: string;
  date: string;
  status?: string;
  template?: {
    name: string;
  } | null;
  workout_exercises: WorkoutExerciseSummary[];
}

const WORKOUT_SELECT_FIELDS = `
  id,
  date,
  status,
  notes,
  workout_exercises (
    id,
    exercise_id,
    order,
    exercise:exercise_id (
      id,
      name,
      target_muscle,
      exercise_type,
      default_distance_unit,
      track_laps
    ),
    workout_sets (
      id,
      workout_exercise_id,
      set_number,
      completed,
      reps,
      weight,
      target_reps,
      target_weight,
      target_duration_seconds,
      target_distance_value,
      intensity_type,
      notes
      ,duration_seconds, distance_value, distance_unit, calories, average_heart_rate, resistance, incline
    )
  )
`;

const WORKOUT_SELECT_FIELDS_WITH_TEMPLATE = `
  id,
  date,
  status,
  notes,
  template:template_id(name),
  workout_exercises (
    id,
    exercise_id,
    order,
    exercise:exercise_id (
      id,
      name,
      target_muscle,
      exercise_type,
      default_distance_unit,
      track_laps
    ),
    workout_sets (
      id,
      workout_exercise_id,
      set_number,
      completed,
      reps,
      weight,
      target_reps,
      target_weight,
      target_duration_seconds,
      target_distance_value,
      intensity_type,
      notes
      ,duration_seconds, distance_value, distance_unit, calories, average_heart_rate, resistance, incline
    )
  )
`;

// A client may be deployed before the additive target-column migration. Keep
// existing workout reads available during that rollout rather than hiding data.
const legacyWorkoutFields = (fields: string) => fields.replace(/^\s*target_(?:reps|weight|duration_seconds|distance_value),\r?\n/gm, '\n');
const missingTargetColumn = (error: { message?: string } | null) =>
  Boolean(error?.message && /target_(?:reps|weight|duration_seconds|distance_value)/.test(error.message));

const WORKOUT_DETAIL_FIELDS = `
  id,
  date,
  notes,
  template:template_id(name),
  workout_exercises (
    id,
    sets,
    reps,
    weight,
    notes,
    duration_seconds, distance_value, distance_unit, calories,
    exercise:exercise_id(name, target_muscle, exercise_type),
    workout_sets(set_number, completed, reps, weight, duration_seconds, distance_value, distance_unit, calories)
  )
`;

const WORKOUT_ANALYTICS_FIELDS = `
  id,
  date,
  status,
  workout_exercises (
    sets,
    reps,
    weight,
    duration_seconds, distance_value, distance_unit, calories,
    exercise:exercise_id(name, target_muscle, exercise_type),
    workout_sets(set_number, completed, reps, weight, duration_seconds, distance_value, distance_unit, calories)
  )
`;

const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';

const logAndReturnError = (message: string, error?: unknown): string => {
  console.error(message, error);
  return message;
};

export const getLocalDateString = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const normalizeExercise = (exercise: any) => {
  if (exercise && typeof exercise === 'object') {
    return Array.isArray(exercise) ? exercise[0] ?? null : exercise;
  }
  return null;
};

const normalizeTemplate = (template: any) => {
  if (template && typeof template === 'object') {
    return Array.isArray(template) ? template[0] ?? null : template;
  }
  return null;
};

const normalizeWorkoutExercises = (exercises: any[] = []): WorkoutExercise[] =>
  exercises
    .map(we => ({
      ...we,
      exercise: normalizeExercise(we.exercise),
      workout_sets: (we.workout_sets ?? [])
        .slice()
        .sort((a: WorkoutSet, b: WorkoutSet) => a.set_number - b.set_number),
    }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

const normalizeWorkout = (data: any, includeTemplate = false): WorkoutWithTemplate => ({
  ...data,
  ...(includeTemplate ? { template: normalizeTemplate(data.template) } : {}),
  workout_exercises: normalizeWorkoutExercises(data.workout_exercises),
});

const normalizeSummaryExercises = (
  exercises: any[] = []
): WorkoutExerciseSummary[] =>
  exercises.map(we => ({
    ...we,
    exercise:
      normalizeExercise(we.exercise) ?? {
        name: 'Unknown',
        target_muscle: 'Unknown',
        exercise_type: 'strength',
      },
  }));

const normalizeWorkoutSummaries = (data: any[] = []) =>
  data.map(w => ({
    ...w,
    workout_exercises: normalizeSummaryExercises(w.workout_exercises),
  }));

const normalizeWorkoutDetail = (data: any): WorkoutDetailSummary => ({
  ...data,
  template: normalizeTemplate(data.template),
  workout_exercises: normalizeSummaryExercises(data.workout_exercises),
});

const resolveWorkoutStatus = (status: string | null | undefined) =>
  status ?? 'scheduled';

const buildWorkoutSetRows = (
  exercises: WorkoutExercise[],
  options?: { onlyExisting?: boolean }
) => {
  const onlyExisting = options?.onlyExisting ?? false;
  return exercises.flatMap(ex =>
    ex.workout_sets
      .filter(set => !onlyExisting || Boolean(set.id))
      .map(set => ({
        ...(set.id ? { id: set.id } : {}),
        workout_exercise_id: set.workout_exercise_id ?? ex.id,
        set_number: set.set_number,
        completed: set.completed ?? false,
        reps: set.reps,
        weight: set.weight,
        ...(set.target_reps !== undefined ? { target_reps: set.target_reps } : {}),
        ...(set.target_weight !== undefined ? { target_weight: set.target_weight } : {}),
        ...(set.target_duration_seconds !== undefined ? { target_duration_seconds: set.target_duration_seconds } : {}),
        ...(set.target_distance_value !== undefined ? { target_distance_value: set.target_distance_value } : {}),
        duration_seconds: set.duration_seconds ?? null,
        distance_value: set.distance_value ?? null,
        distance_unit: set.distance_unit ?? null,
        calories: set.calories ?? null,
        average_heart_rate: set.average_heart_rate ?? null,
        resistance: set.resistance ?? null,
        incline: set.incline ?? null,
        intensity_type: set.intensity_type ?? 'normal',
        notes: set.notes ?? null,
      }))
  );
};

const buildWorkoutExerciseRows = (exercises: BuilderExerciseConfig[]) =>
  exercises.map(ex => ({
    workout_id: '',
    exercise_id: ex.exercise_id,
    order: ex.order,
    sets: ex.sets.length,
    reps: ex.exercise_type === 'strength' ? ex.sets[0]?.reps ?? 0 : null,
    weight: ex.exercise_type === 'strength' ? ex.sets[0]?.weight ?? null : null,
    duration_seconds: ex.exercise_type === 'cardio' ? ex.sets.reduce((sum, set) => sum + Number(set.duration_seconds ?? 0), 0) : null,
    distance_value: ex.exercise_type === 'cardio' && ex.sets.length === 1 ? ex.sets[0]?.distance_value ?? null : null,
    distance_unit: ex.exercise_type === 'cardio' && ex.sets.length === 1 ? ex.sets[0]?.distance_unit ?? null : null,
    calories: ex.exercise_type === 'cardio' ? ex.sets.reduce((sum, set) => sum + Number(set.calories ?? 0), 0) : null,
  }));

const buildWorkoutSetInsertRows = (
  exercises: BuilderExerciseConfig[],
  workoutExerciseLookup: Map<string, string>
) =>
  exercises.flatMap(ex => {
    const workoutExerciseId = workoutExerciseLookup.get(
      `${ex.exercise_id}-${ex.order}`
    );
    if (!workoutExerciseId) return [];

    return ex.sets.map(set => ({
      workout_exercise_id: workoutExerciseId,
      set_number: set.set_number,
      reps: set.reps,
      weight: set.weight,
      target_reps: set.reps,
      target_weight: set.weight,
      duration_seconds: set.duration_seconds ?? null,
      distance_value: set.distance_value ?? null,
      target_duration_seconds: set.duration_seconds ?? null,
      target_distance_value: set.distance_value ?? null,
      distance_unit: set.distance_unit ?? null,
      calories: set.calories ?? null,
      average_heart_rate: set.average_heart_rate ?? null,
      resistance: set.resistance ?? null,
      incline: set.incline ?? null,
      intensity_type: set.intensity_type ?? 'normal',
      notes: set.notes ?? null,
    }));
  });

const normalizeBuilderExercises = (
  exercises: BuilderExerciseConfig[]
): BuilderExerciseConfig[] =>
  exercises
    .filter(ex => Boolean(ex.exercise_id))
    .map((ex, idx) => ({
      ...ex,
      order: idx,
      sets:
        ex.sets.length > 0
          ? ex.sets.map((set, setIdx) => ({
              set_number: setIdx + 1,
              reps: ex.exercise_type === 'strength' ? Number(set.reps ?? 0) : null,
              weight: ex.exercise_type === 'strength' ? (set.weight == null ? null : Number(set.weight)) : null,
              duration_seconds: ex.exercise_type === 'cardio' ? Number(set.duration_seconds ?? 0) : null,
              distance_value: ex.exercise_type === 'cardio' && set.distance_value != null ? Number(set.distance_value) : null,
              distance_unit: ex.exercise_type === 'cardio' ? set.distance_unit ?? null : null,
              calories: ex.exercise_type === 'cardio' && set.calories != null ? Number(set.calories) : null,
              average_heart_rate: ex.exercise_type === 'cardio' && set.average_heart_rate != null ? Number(set.average_heart_rate) : null,
              resistance: ex.exercise_type === 'cardio' && set.resistance != null ? Number(set.resistance) : null,
              incline: ex.exercise_type === 'cardio' && set.incline != null ? Number(set.incline) : null,
              intensity_type: set.intensity_type ?? 'normal',
              notes: set.notes ?? undefined,
            }))
          : [
              {
                set_number: 1,
                reps: ex.exercise_type === 'strength' ? 8 : null,
                weight: ex.exercise_type === 'strength' ? 0 : null,
                duration_seconds: ex.exercise_type === 'cardio' ? 1800 : null,
                distance_value: null,
                distance_unit: ex.exercise_type === 'cardio' ? 'mi' : null,
                intensity_type: 'normal',
                notes: undefined,
              },
            ],
    }));

export interface PersistedBuilderExercise {
  id: string;
  exercise_id: string;
  order: number;
  workout_sets: Array<BuilderWorkoutSet & { completed?: boolean }>;
}

const comparableBuilderSet = (
  set: BuilderWorkoutSet,
  exerciseType: BuilderExerciseConfig['exercise_type']
) => ({
  set_number: set.set_number,
  reps: exerciseType === 'strength' ? Number(set.target_reps ?? set.reps ?? 0) : null,
  weight: exerciseType === 'strength' ? Number(set.target_weight ?? set.weight ?? 0) : null,
  duration_seconds: exerciseType === 'cardio' ? Number(set.target_duration_seconds ?? set.duration_seconds ?? 0) : null,
  distance_value:
    exerciseType === 'cardio' && (set.target_distance_value ?? set.distance_value) != null
      ? Number(set.target_distance_value ?? set.distance_value)
      : null,
  distance_unit: exerciseType === 'cardio' ? set.distance_unit ?? null : null,
  calories:
    exerciseType === 'cardio' && set.calories != null ? Number(set.calories) : null,
  average_heart_rate:
    exerciseType === 'cardio' && set.average_heart_rate != null
      ? Number(set.average_heart_rate)
      : null,
  resistance:
    exerciseType === 'cardio' && set.resistance != null ? Number(set.resistance) : null,
  incline:
    exerciseType === 'cardio' && set.incline != null ? Number(set.incline) : null,
  intensity_type: set.intensity_type ?? 'normal',
  notes: set.notes ?? null,
});

const isBuilderExerciseAdjusted = (
  existing: PersistedBuilderExercise,
  next: BuilderExerciseConfig
) => {
  if (existing.exercise_id !== next.exercise_id) return true;

  const existingSets = [...existing.workout_sets]
    .sort((a, b) => a.set_number - b.set_number)
    .map(set => comparableBuilderSet(set, next.exercise_type));
  const nextSets = [...next.sets]
    .sort((a, b) => a.set_number - b.set_number)
    .map(set => comparableBuilderSet(set, next.exercise_type));

  return JSON.stringify(existingSets) !== JSON.stringify(nextSets);
};

export const getWorkoutBuilderUpdatePlan = (
  existingExercises: PersistedBuilderExercise[],
  nextExercises: BuilderExerciseConfig[]
) => {
  const existingById = new Map(existingExercises.map(exercise => [exercise.id, exercise]));
  const preservedIds = new Set<string>();
  const exercisesToUpdate: Array<{ id: string; exercise: BuilderExerciseConfig }> = [];
  const exercisesToInsert: BuilderExerciseConfig[] = [];

  nextExercises.forEach(exercise => {
    const existing = exercise.workout_exercise_id
      ? existingById.get(exercise.workout_exercise_id)
      : undefined;

    if (existing && !isBuilderExerciseAdjusted(existing, exercise)) {
      preservedIds.add(existing.id);
      exercisesToUpdate.push({ id: existing.id, exercise });
      return;
    }

    exercisesToInsert.push(exercise);
  });

  return {
    deleteIds: existingExercises
      .filter(exercise => !preservedIds.has(exercise.id))
      .map(exercise => exercise.id),
    exercisesToInsert,
    exercisesToUpdate,
  };
};

const insertWorkoutExercisesAndSets = async (
  workoutId: string,
  exercisesToSave: BuilderExerciseConfig[]
) => {
  const workoutExerciseRows = buildWorkoutExerciseRows(exercisesToSave).map(
    row => ({
      ...row,
      workout_id: workoutId,
    })
  );

  const { data: workoutExercises, error: exercisesError } = await supabase
    .from('workout_exercises')
    .insert(workoutExerciseRows)
    .select();

  if (exercisesError || !workoutExercises) {
    throw exercisesError ?? new Error('Failed to save workout exercises.');
  }

  const workoutExerciseLookup = new Map<string, string>();
  workoutExercises.forEach((row: any) => {
    const key = `${row.exercise_id}-${row.order}`;
    if (!workoutExerciseLookup.has(key)) {
      workoutExerciseLookup.set(key, row.id);
    }
  });

  const setRows = buildWorkoutSetInsertRows(
    exercisesToSave,
    workoutExerciseLookup
  );

  if (setRows.length === 0) return;

  let { error: setsError } = await supabase
    .from('workout_sets')
    .insert(setRows);
  if (missingTargetColumn(setsError)) {
    const legacyRows = setRows.map(({ target_reps, target_weight, target_duration_seconds, target_distance_value, ...row }) => row);
    ({ error: setsError } = await supabase.from('workout_sets').insert(legacyRows));
  }

  if (setsError) {
    throw setsError;
  }
};

export async function saveWorkout({
  workoutId,
  date,
  status,
  notes,
  exercises,
  userId,
  onlyExistingSets = false,
}: {
  workoutId: string;
  date?: string;
  status?: string;
  notes?: string | null;
  exercises: WorkoutExercise[];
  userId: string;
  onlyExistingSets?: boolean;
}): Promise<ServiceResult<null>> {
  try {
    if (date || status || notes !== undefined) {
      const { error } = await supabase
        .from('workouts')
        .update({
          ...(date ? { date } : {}),
          ...(status ? { status } : {}),
          ...(notes !== undefined ? { notes } : {}),
        })
        .eq('id', workoutId)
        .eq('user_id', userId);

      if (error) {
        return {
          data: null,
          error: logAndReturnError('Failed to update workout.', error),
        };
      }
    }

    const setRows = buildWorkoutSetRows(exercises, {
      onlyExisting: onlyExistingSets,
    });

    if (setRows.length > 0) {
      const { error } = await supabase
        .from('workout_sets')
        .upsert(setRows, { onConflict: 'id' });

      if (error) {
        return {
          data: null,
          error: logAndReturnError('Failed to update workout sets.', error),
        };
      }
    }

    return { data: null, error: null };
  } catch (error) {
    return {
      data: null,
      error: logAndReturnError(DEFAULT_ERROR_MESSAGE, error),
    };
  }
}

export async function updateWorkoutStatus({
  workoutId,
  userId,
  status,
}: {
  workoutId: string;
  userId: string;
  status: string;
}): Promise<ServiceResult<null>> {
  const { error } = await supabase
    .from('workouts')
    .update({ status })
    .eq('id', workoutId)
    .eq('user_id', userId);

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to update workout status.', error),
    };
  }

  return { data: null, error: null };
}

export async function fetchOtherInProgressWorkout({
  userId,
  workoutId,
}: {
  userId: string;
  workoutId: string;
}): Promise<ServiceResult<{ id: string; date: string } | null>> {
  const { data, error } = await supabase
    .from('workouts')
    .select('id,date')
    .eq('user_id', userId)
    .eq('status', 'in_progress')
    .neq('id', workoutId)
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    data: data ?? null,
    error: error ? logAndReturnError('Failed to check active workouts.', error) : null,
  };
}

export async function updateWorkoutSetCompletion({
  setId,
  completed,
}: {
  setId: string;
  completed: boolean;
}): Promise<ServiceResult<null>> {
  const { data, error } = await supabase
    .from('workout_sets')
    .update({ completed })
    .eq('id', setId)
    .select('id')
    .maybeSingle();

  if (error || !data) {
    return {
      data: null,
      error: logAndReturnError('Failed to update workout set completion.', error),
    };
  }

  return { data: null, error: null };
}

export async function updateWorkoutSetPerformance(setId: string, changes: Partial<WorkoutSet>): Promise<ServiceResult<null>> {
  const allowed = ['reps', 'weight', 'duration_seconds', 'distance_value', 'distance_unit'] as const;
  const update = Object.fromEntries(allowed.filter(key => changes[key] !== undefined).map(key => [key, changes[key]]));
  if (!Object.keys(update).length) return { data: null, error: null };
  const { data, error } = await supabase.from('workout_sets').update(update).eq('id', setId).select('id').maybeSingle();
  return error || !data
    ? { data: null, error: logAndReturnError('Failed to save set performance.', error) }
    : { data: null, error: null };
}

export async function updateWorkoutNotes(workoutId: string, userId: string, notes: string): Promise<ServiceResult<null>> {
  const { error } = await supabase.from('workouts').update({ notes }).eq('id', workoutId).eq('user_id', userId);
  return { data: null, error: error ? logAndReturnError('Failed to save workout notes.', error) : null };
}

export interface PreviousExercisePerformance {
  date: string;
  sets: WorkoutSet[];
}

export async function fetchPreviousExercisePerformance({
  userId, workoutId, date, exerciseIds,
}: {
  userId: string; workoutId: string; date: string; exerciseIds: string[];
}): Promise<ServiceResult<Record<string, PreviousExercisePerformance>>> {
  if (!exerciseIds.length) return { data: {}, error: null };
  const { data, error } = await supabase.from('workout_exercises')
    .select('exercise_id, workout:workout_id!inner(id,date,status,user_id), workout_sets(set_number,completed,reps,weight,duration_seconds,distance_value,distance_unit,calories,average_heart_rate,resistance,incline)')
    .in('exercise_id', Array.from(new Set(exerciseIds)))
    .eq('workout.user_id', userId)
    .eq('workout.status', 'completed')
    .lte('workout.date', date)
    .neq('workout.id', workoutId);
  if (error) return { data: null, error: logAndReturnError('Failed to load previous exercise performance.', error) };
  const previous: Record<string, PreviousExercisePerformance> = {};
  for (const row of data ?? []) {
    const workout = Array.isArray(row.workout) ? row.workout[0] : row.workout;
    const eligibleSets = (row.workout_sets ?? []).filter((set: WorkoutSet) => set.completed).sort((a: WorkoutSet, b: WorkoutSet) => a.set_number - b.set_number);
    if (!workout || !eligibleSets.length) continue;
    if (!previous[row.exercise_id] || workout.date > previous[row.exercise_id].date) {
      previous[row.exercise_id] = { date: workout.date, sets: eligibleSets };
    }
  }
  return { data: previous, error: null };
}

export async function insertWorkoutSet({
  workoutExerciseId,
  setNumber,
  reps = 8,
  weight = 0,
  intensityType = 'normal',
  notes = null,
  durationSeconds = null,
  distanceValue = null,
  distanceUnit = null,
  calories = null,
}: {
  workoutExerciseId: string;
  setNumber: number;
  reps?: number | null;
  weight?: number | null;
  intensityType?: string;
  notes?: string | null;
  durationSeconds?: number | null;
  distanceValue?: number | null;
  distanceUnit?: DistanceUnit | null;
  calories?: number | null;
}): Promise<ServiceResult<WorkoutSet>> {
  const { data, error } = await supabase
    .from('workout_sets')
    .insert({
      workout_exercise_id: workoutExerciseId,
      set_number: setNumber,
      reps,
      weight,
      intensity_type: intensityType,
      notes,
      duration_seconds: durationSeconds,
      distance_value: distanceValue,
      distance_unit: distanceUnit,
      calories,
    })
    .select()
    .single();

  if (error || !data) {
    return {
      data: null,
      error: logAndReturnError('Failed to add workout set.', error),
    };
  }

  return {
    data: {
      id: data.id,
      workout_exercise_id: data.workout_exercise_id,
      set_number: data.set_number,
      completed: data.completed ?? false,
      reps: data.reps,
      weight: data.weight,
      intensity_type: data.intensity_type,
      notes: data.notes ?? undefined,
      duration_seconds: data.duration_seconds,
      distance_value: data.distance_value,
      distance_unit: data.distance_unit,
      calories: data.calories,
    },
    error: null,
  };
}

export async function deleteWorkoutSet({
  setId,
}: {
  setId: string;
}): Promise<ServiceResult<null>> {
  const { error } = await supabase
    .from('workout_sets')
    .delete()
    .eq('id', setId);

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to delete workout set.', error),
    };
  }

  return { data: null, error: null };
}

export async function renumberWorkoutSets(sets: WorkoutSet[]): Promise<ServiceResult<null>> {
  const ordered = [...sets].sort((a, b) => a.set_number - b.set_number);
  for (let index = 0; index < ordered.length; index += 1) {
    const set = ordered[index];
    const setNumber = index + 1;
    if (!set.id || set.set_number === setNumber) continue;
    const { error } = await supabase.from('workout_sets')
      .update({ set_number: setNumber }).eq('id', set.id);
    if (error) return { data: null, error: logAndReturnError('Failed to renumber workout sets.', error) };
  }
  return { data: null, error: null };
}

export async function deleteWorkout(
  workoutId: string,
  userId: string
): Promise<ServiceResult<null>> {
  const { error } = await supabase
    .from('workouts')
    .delete()
    .eq('id', workoutId)
    .eq('user_id', userId);

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to delete workout.', error),
    };
  }

  return { data: null, error: null };
}

export async function fetchWorkoutOverview({
  userId,
  includeTemplate,
  limitCompleted = 9,
}: {
  userId: string;
  includeTemplate?: boolean;
  limitCompleted?: number;
}): Promise<
  ServiceResult<{
    scheduled: WorkoutWithTemplate[];
    inProgress?: WorkoutWithTemplate[];
    completed: WorkoutWithTemplate[];
    completedCount: number;
  }>
> {
  const fields = includeTemplate
    ? WORKOUT_SELECT_FIELDS_WITH_TEMPLATE
    : WORKOUT_SELECT_FIELDS;

  const load = (selectFields: string) => Promise.all([
    supabase
      .from('workouts')
      .select(selectFields)
      .eq('user_id', userId)
      .or('status.eq.scheduled,status.is.null')
      .order('date', { ascending: true }),
    supabase
      .from('workouts')
      .select(selectFields)
      .eq('user_id', userId)
      .eq('status', 'in_progress')
      .order('date', { ascending: true }),
    supabase
      .from('workouts')
      .select(selectFields, { count: 'exact' })
      .eq('user_id', userId)
      .eq('status', 'completed')
      .order('date', { ascending: false })
      .limit(limitCompleted),
  ]);
  let [scheduledResponse, inProgressResponse, completedResponse] = await load(fields);
  if ([scheduledResponse.error, inProgressResponse.error, completedResponse.error].some(missingTargetColumn)) {
    [scheduledResponse, inProgressResponse, completedResponse] = await load(legacyWorkoutFields(fields));
  }

  if (scheduledResponse.error || inProgressResponse.error || completedResponse.error) {
    return {
      data: null,
      error: logAndReturnError(
        'Failed to fetch workouts.',
        scheduledResponse.error ?? inProgressResponse.error ?? completedResponse.error
      ),
    };
  }

  const scheduled = (scheduledResponse.data ?? []).map(item =>
    normalizeWorkout(item, includeTemplate)
  );
  const inProgress = (inProgressResponse.data ?? []).map(item => normalizeWorkout(item, includeTemplate));
  const completed = (completedResponse.data ?? []).map(item =>
    normalizeWorkout(item, includeTemplate)
  );

  const normalizedScheduled = scheduled.map(workout => ({
    ...workout,
    status: resolveWorkoutStatus(workout.status),
  }));

  const normalizedCompleted = completed.map(workout => ({
    ...workout,
    status: resolveWorkoutStatus(workout.status),
  }));

  return {
    data: {
      scheduled: normalizedScheduled,
      inProgress,
      completed: normalizedCompleted,
      completedCount: completedResponse.count ?? normalizedCompleted.length,
    },
    error: null,
  };
}

export async function fetchAllCompletedWorkouts({
  userId,
  includeTemplate,
}: {
  userId: string;
  includeTemplate?: boolean;
}): Promise<ServiceResult<WorkoutWithTemplate[]>> {
  const fields = includeTemplate
    ? WORKOUT_SELECT_FIELDS_WITH_TEMPLATE
    : WORKOUT_SELECT_FIELDS;
  const load = (selectFields: string) => supabase
    .from('workouts')
    .select(selectFields)
    .eq('user_id', userId)
    .eq('status', 'completed')
    .order('date', { ascending: false });
  let { data, error } = await load(fields);
  if (missingTargetColumn(error)) ({ data, error } = await load(legacyWorkoutFields(fields)));

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to fetch completed workouts.', error),
    };
  }

  const todayString = getLocalDateString();
  const normalized = (data ?? []).map(item =>
    normalizeWorkout(item, includeTemplate)
  );

  const completed = normalized.map(workout => ({
    ...workout,
    status:
      workout.status ??
      (workout.date >= todayString ? 'scheduled' : 'completed'),
  }));

  return { data: completed, error: null };
}

export async function deleteWorkouts(
  workoutIds: string[],
  userId: string
): Promise<ServiceResult<string[]>> {
  const uniqueIds = Array.from(new Set(workoutIds));
  if (uniqueIds.length === 0) return { data: [], error: null };

  const { data, error } = await supabase
    .from('workouts')
    .delete()
    .eq('user_id', userId)
    .in('id', uniqueIds)
    .select('id');

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to delete workouts.', error),
    };
  }

  return { data: (data ?? []).map(item => item.id as string), error: null };
}

export async function moveWorkouts(
  updates: Array<{ id: string; date: string }>,
  userId: string
): Promise<ServiceResult<Array<{ id: string; date: string }>>> {
  if (updates.length === 0) return { data: [], error: null };

  const results = await Promise.all(updates.map(async ({ id, date }) => {
    try {
      const { data, error } = await supabase
        .from('workouts')
        .update({ date })
        .eq('user_id', userId)
        .eq('id', id)
        .select('id, date');
      return { id, date, saved: !error && data?.length === 1, error };
    } catch (error) {
      return { id, date, saved: false, error };
    }
  }));
  const moved = results.filter(result => result.saved).map(({ id, date }) => ({ id, date }));
  const failure = results.find(result => !result.saved);
  return {
    data: moved,
    error: failure
      ? failure.error
        ? logAndReturnError('Failed to move selected workouts.', failure.error)
        : 'Some selected workouts could not be moved.'
      : null,
  };
}

export async function fetchWorkoutsInDateRange({
  userId,
  startDate,
  endDate,
}: {
  userId: string;
  startDate: string;
  endDate: string;
}): Promise<ServiceResult<WorkoutWithTemplate[]>> {
  const load = (selectFields: string) => supabase
    .from('workouts')
    .select(selectFields)
    .eq('user_id', userId)
    .gte('date', startDate)
    .lte('date', endDate)
    .order('date', { ascending: true });
  let { data, error } = await load(WORKOUT_SELECT_FIELDS_WITH_TEMPLATE);
  if (missingTargetColumn(error)) ({ data, error } = await load(legacyWorkoutFields(WORKOUT_SELECT_FIELDS_WITH_TEMPLATE)));

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to fetch calendar workouts.', error),
    };
  }

  return {
    data: (data ?? []).map(item => ({
      ...normalizeWorkout(item, true),
      status: resolveWorkoutStatus((item as any).status),
    })),
    error: null,
  };
}

export async function fetchWorkoutById({
  workoutId,
  userId,
}: {
  workoutId: string;
  userId: string;
}): Promise<ServiceResult<Workout>> {
  const load = (selectFields: string) => supabase
    .from('workouts')
    .select(selectFields)
    .eq('id', workoutId)
    .eq('user_id', userId)
    .order('order', { foreignTable: 'workout_exercises', ascending: true })
    .single();
  let { data, error } = await load(WORKOUT_SELECT_FIELDS);
  if (missingTargetColumn(error)) ({ data, error } = await load(legacyWorkoutFields(WORKOUT_SELECT_FIELDS)));

  if (error || !data) {
    return {
      data: null,
      error: logAndReturnError('Failed to fetch workout.', error),
    };
  }

  return { data: normalizeWorkout(data), error: null };
}

export async function fetchWorkoutDetail({
  workoutId,
  userId,
}: {
  workoutId: string;
  userId: string;
}): Promise<ServiceResult<WorkoutDetailSummary>> {
  const { data, error } = await supabase
    .from('workouts')
    .select(WORKOUT_DETAIL_FIELDS)
    .eq('id', workoutId)
    .eq('user_id', userId)
    .single();

  if (error || !data) {
    return {
      data: null,
      error: logAndReturnError('Failed to fetch workout details.', error),
    };
  }

  return { data: normalizeWorkoutDetail(data), error: null };
}

export async function fetchAnalyticsWorkouts({
  userId,
}: {
  userId: string;
}): Promise<ServiceResult<WorkoutDetailSummary[]>> {
  const { data, error } = await supabase
    .from('workouts')
    .select(WORKOUT_ANALYTICS_FIELDS)
    .eq('status', 'completed')
    .eq('user_id', userId)
    .order('date', { ascending: true });

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to fetch analytics workouts.', error),
    };
  }

  return { data: normalizeWorkoutSummaries(data ?? []), error: null };
}

export async function fetchTemplateBuilderExercises(
  templateId: string
): Promise<ServiceResult<BuilderExerciseConfig[]>> {
  const { data, error } = await supabase
    .from('template_exercises')
    .select(
      `
      id,
      exercise_id,
      sets,
      reps,
      weight,
      duration_seconds,
      distance_value,
      distance_unit,
      calories,
      average_heart_rate,
      resistance,
      incline,
      order,
      exercise:exercises!template_exercises_exercise_id_fkey (
        id,
        name,
        target_muscle,
        exercise_type,
        track_laps
      )
    `
    )
    .eq('template_id', templateId)
    .order('order', { ascending: true });

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to import template.', error),
    };
  }

  const cleaned = (data ?? []).map((item: any, i: number) => ({
    id: `template-${templateId}-${item.exercise_id}-${i}`,
    exercise_id: item.exercise_id,
    name: item.exercise?.name ?? '',
    target_muscle: item.exercise?.target_muscle ?? '',
    exercise_type: item.exercise?.exercise_type ?? 'strength',
    track_laps: Boolean(item.exercise?.track_laps),
    order: item.order ?? i,
    sets: Array.from({ length: item.sets ?? 3 }, (_, idx) => ({
      set_number: idx + 1,
      reps: item.exercise?.exercise_type === 'cardio' ? null : item.reps ?? 8,
      weight: item.exercise?.exercise_type === 'cardio' ? null : item.weight ?? null,
      duration_seconds: item.exercise?.exercise_type === 'cardio' ? item.duration_seconds ?? 1800 : null,
      distance_value: item.distance_value ?? null,
      distance_unit: item.distance_unit ?? (item.exercise?.exercise_type === 'cardio' ? 'mi' : null),
      calories: item.calories ?? null,
      average_heart_rate: item.average_heart_rate ?? null,
      resistance: item.resistance ?? null,
      incline: item.incline ?? null,
      intensity_type: 'normal',
    })),
  }));

  return { data: cleaned, error: null };
}

export async function fetchWorkoutBuilderExercises(
  workoutId: string
): Promise<ServiceResult<{ exercises: BuilderExerciseConfig[]; date: string | null }>> {
  const fields = `
      id,
      exercise_id,
      order,
      exercise:exercise_id (
        id,
        name,
        target_muscle,
        exercise_type,
        track_laps
      ),
      workout_sets (
        set_number,
        reps,
        weight,
        target_reps,
        target_weight,
        target_duration_seconds,
        target_distance_value,
        intensity_type
        ,notes, duration_seconds, distance_value, distance_unit, calories, average_heart_rate, resistance, incline
      )
    `;
  const load = (selectFields: string) => supabase.from('workout_exercises')
    .select(selectFields).eq('workout_id', workoutId).order('order', { ascending: true });
  let { data, error } = await load(fields);
  if (missingTargetColumn(error)) ({ data, error } = await load(legacyWorkoutFields(fields)));

  if (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to import workout.', error),
    };
  }

  const { data: workoutMeta } = await supabase
    .from('workouts')
    .select('date')
    .eq('id', workoutId)
    .single();

  const importedDate = workoutMeta?.date ?? null;

  const cleaned: BuilderExerciseConfig[] = (data ?? []).map((item: any, i: number) => ({
    id: `workout-${workoutId}-${item.exercise_id}-${i}`,
    workout_exercise_id: item.id,
    exercise_id: item.exercise_id,
    name: item.exercise?.name ?? '',
    target_muscle: item.exercise?.target_muscle ?? '',
    exercise_type: item.exercise?.exercise_type ?? 'strength',
    track_laps: Boolean(item.exercise?.track_laps),
    order: item.order ?? i,
    sets:
      item.workout_sets?.length > 0
        ? [...item.workout_sets]
          .sort((a: any, b: any) => a.set_number - b.set_number)
          .map((set: any) => ({
            set_number: set.set_number,
            reps: set.target_reps ?? set.reps ?? 0,
            weight: set.target_weight ?? set.weight ?? null,
            intensity_type: set.intensity_type ?? 'normal',
            notes: set.notes ?? undefined,
            duration_seconds: set.target_duration_seconds ?? set.duration_seconds ?? null,
            distance_value: set.target_distance_value ?? set.distance_value ?? null,
            distance_unit: set.distance_unit ?? null,
            calories: set.calories ?? null,
            average_heart_rate: set.average_heart_rate ?? null,
            resistance: set.resistance ?? null,
            incline: set.incline ?? null,
          }))
        : [
            {
              set_number: 1,
              reps: item.exercise?.exercise_type === 'cardio' ? null : 8,
              weight: item.exercise?.exercise_type === 'cardio' ? null : 0,
              duration_seconds: item.exercise?.exercise_type === 'cardio' ? 1800 : null,
              distance_unit: item.exercise?.exercise_type === 'cardio' ? 'mi' as DistanceUnit : null,
              intensity_type: 'normal',
            },
          ],
  }));

  return { data: { exercises: cleaned, date: importedDate }, error: null };
}

export async function createWorkoutFromBuilder({
  userId,
  date,
  notes,
  exercises,
}: {
  userId: string;
  date: string;
  notes?: string | null;
  exercises: BuilderExerciseConfig[];
}): Promise<ServiceResult<{ id: string }>> {
  let createdWorkoutId: string | undefined;
  try {
    const normalizedExercises = normalizeBuilderExercises(exercises);

    const { data: workoutData, error: workoutError } = await supabase
      .from('workouts')
      .insert([{ date, status: 'scheduled', user_id: userId, ...(notes !== undefined ? { notes } : {}) }])
      .select()
      .single();

    if (workoutError || !workoutData) {
      return {
        data: null,
        error: logAndReturnError('Failed to create workout.', workoutError),
      };
    }

    createdWorkoutId = workoutData.id;
    await insertWorkoutExercisesAndSets(workoutData.id, normalizedExercises);
    return { data: { id: workoutData.id }, error: null };
  } catch (error) {
    if (createdWorkoutId) {
      const { error: cleanupError } = await supabase.from('workouts').delete()
        .eq('id', createdWorkoutId).eq('user_id', userId);
      if (cleanupError) {
        return { data: null, error: 'Workout was only partially saved and cleanup failed. Refresh and remove the incomplete workout before retrying.' };
      }
    }
    return {
      data: null,
      error: logAndReturnError('Failed to save workout.', error),
    };
  }
}

export async function updateWorkoutFromBuilder({
  workoutId,
  date,
  exercises,
}: {
  workoutId: string;
  date: string;
  exercises: BuilderExerciseConfig[];
}): Promise<ServiceResult<null>> {
  try {
    const normalizedExercises = normalizeBuilderExercises(exercises);

    const existingFields = `
        id,
        exercise_id,
        order,
        workout_sets (
          set_number,
          reps,
          weight,
          target_reps,
          target_weight,
          target_duration_seconds,
          target_distance_value,
          duration_seconds,
          distance_value,
          distance_unit,
          calories,
          average_heart_rate,
          resistance,
          incline,
          intensity_type,
          notes,
          completed
        )
      `;
    const loadExisting = (selectFields: string) => supabase.from('workout_exercises')
      .select(selectFields).eq('workout_id', workoutId).order('order', { ascending: true });
    let { data: existingData, error: fetchError } = await loadExisting(existingFields);
    if (missingTargetColumn(fetchError)) ({ data: existingData, error: fetchError } = await loadExisting(legacyWorkoutFields(existingFields)));

    if (fetchError) {
      return {
        data: null,
        error: logAndReturnError('Failed to update workout.', fetchError),
      };
    }

    const updatePlan = getWorkoutBuilderUpdatePlan(
      (existingData ?? []) as unknown as PersistedBuilderExercise[],
      normalizedExercises
    );

    const { error: updateError } = await supabase
      .from('workouts')
      .update({ date })
      .eq('id', workoutId);

    if (updateError) {
      return {
        data: null,
        error: logAndReturnError('Failed to update workout.', updateError),
      };
    }

    const exerciseRows = buildWorkoutExerciseRows(normalizedExercises);
    const rowByExercise = new Map(
      normalizedExercises.map((exercise, index) => [exercise, exerciseRows[index]])
    );

    for (const { id, exercise } of updatePlan.exercisesToUpdate) {
      const row = rowByExercise.get(exercise);
      if (!row) continue;
      const { workout_id: _workoutId, ...updates } = row;
      const { error } = await supabase
        .from('workout_exercises')
        .update(updates)
        .eq('id', id)
        .eq('workout_id', workoutId);

      if (error) {
        return {
          data: null,
          error: logAndReturnError('Failed to update workout.', error),
        };
      }
    }

    if (updatePlan.deleteIds.length > 0) {
      const { error: deleteError } = await supabase
        .from('workout_exercises')
        .delete()
        .eq('workout_id', workoutId)
        .in('id', updatePlan.deleteIds);

      if (deleteError) {
        return {
          data: null,
          error: logAndReturnError('Failed to update workout.', deleteError),
        };
      }
    }

    if (updatePlan.exercisesToInsert.length > 0) {
      await insertWorkoutExercisesAndSets(workoutId, updatePlan.exercisesToInsert);
    }

    return { data: null, error: null };
  } catch (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to update workout.', error),
    };
  }
}

export async function duplicateWorkoutFromExercises({
  userId,
  exercises,
  date,
  status = 'scheduled',
}: {
  userId: string;
  exercises: BuilderExerciseConfig[];
  date: string;
  status?: string;
}): Promise<ServiceResult<{ id: string }>> {
  try {
    const normalizedExercises = normalizeBuilderExercises(exercises);
    if (normalizedExercises.length === 0) {
      return {
        data: null,
        error: 'No exercises available to duplicate.',
      };
    }

    const { data: newWorkout, error: workoutError } = await supabase
      .from('workouts')
      .insert({ date, status, user_id: userId })
      .select()
      .single();

    if (workoutError || !newWorkout) {
      return {
        data: null,
        error: logAndReturnError('Failed to create workout.', workoutError),
      };
    }

    await insertWorkoutExercisesAndSets(newWorkout.id, normalizedExercises);
    return { data: { id: newWorkout.id }, error: null };
  } catch (error) {
    return {
      data: null,
      error: logAndReturnError('Failed to duplicate workout.', error),
    };
  }
}

export const workoutService = {
  fetchWorkoutOverview,
  fetchAllCompletedWorkouts,
  fetchWorkoutsInDateRange,
  fetchWorkoutById,
  fetchWorkoutDetail,
  fetchAnalyticsWorkouts,
  fetchTemplateBuilderExercises,
  fetchWorkoutBuilderExercises,
  saveWorkout,
  updateWorkoutStatus,
  updateWorkoutSetCompletion,
  renumberWorkoutSets,
  deleteWorkout,
  createWorkoutFromBuilder,
  updateWorkoutFromBuilder,
  duplicateWorkoutFromExercises,
};
