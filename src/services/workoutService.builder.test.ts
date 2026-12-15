import {
  createWorkoutFromBuilder,
  fetchWorkoutBuilderExercises,
  getWorkoutBuilderUpdatePlan,
  PersistedBuilderExercise,
} from './workoutService';
import { BuilderExerciseConfig } from '../types/workoutBuilder';
import { supabase } from '../supabase/client';

jest.mock('../supabase/client', () => ({
  supabase: { from: jest.fn() },
}));

const existingExercise = (
  id: string,
  exerciseId: string,
  order: number,
  reps: number,
  completed: boolean
): PersistedBuilderExercise => ({
  id,
  exercise_id: exerciseId,
  order,
  workout_sets: [
    {
      set_number: 1,
      reps,
      weight: 100,
      intensity_type: 'normal',
      completed,
    },
  ],
});

it('stores prescribed targets when the builder creates workout sets', async () => {
  const insertSets = jest.fn().mockResolvedValue({ error: null });
  jest.mocked(supabase.from).mockImplementation((table: string) => {
    if (table === 'workouts') return { insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'workout-1' }, error: null }) }) }) } as any;
    if (table === 'workout_exercises') return { insert: () => ({ select: async () => ({ data: [{ id: 'entry-1', exercise_id: 'row', order: 0 }], error: null }) }) } as any;
    return { insert: insertSets } as any;
  });

  const result = await createWorkoutFromBuilder({ userId: 'user-1', date: '2026-12-14', exercises: [editedExercise('entry-1', 'row', 0, 10)] });

  expect(result.error).toBeNull();
  expect(insertSets).toHaveBeenCalledWith([expect.objectContaining({ reps: 10, weight: 100, target_reps: 10, target_weight: 100 })]);
});

const editedExercise = (
  workoutExerciseId: string,
  exerciseId: string,
  order: number,
  reps: number
): BuilderExerciseConfig => ({
  id: `builder-${workoutExerciseId}`,
  workout_exercise_id: workoutExerciseId,
  exercise_id: exerciseId,
  name: exerciseId,
  exercise_type: 'strength',
  order,
  sets: [
    {
      set_number: 1,
      reps,
      weight: 100,
      intensity_type: 'normal',
    },
  ],
});

describe('getWorkoutBuilderUpdatePlan', () => {
  it('preserves every exercise when only the workout date or exercise order changes', () => {
    const bench = existingExercise('workout-exercise-1', 'bench', 0, 8, true);
    const row = existingExercise('workout-exercise-2', 'row', 1, 10, true);

    const plan = getWorkoutBuilderUpdatePlan(
      [bench, row],
      [
        editedExercise(row.id, row.exercise_id, 0, 10),
        editedExercise(bench.id, bench.exercise_id, 1, 8),
      ]
    );

    expect(plan.deleteIds).toEqual([]);
    expect(plan.exercisesToInsert).toEqual([]);
    expect(plan.exercisesToUpdate.map(item => item.id)).toEqual([
      'workout-exercise-2',
      'workout-exercise-1',
    ]);
  });

  it('replaces only the exercise whose set programming changed', () => {
    const bench = existingExercise('workout-exercise-1', 'bench', 0, 8, true);
    const row = existingExercise('workout-exercise-2', 'row', 1, 10, true);
    const adjustedBench = editedExercise(bench.id, bench.exercise_id, 0, 12);
    const untouchedRow = editedExercise(row.id, row.exercise_id, 1, 10);

    const plan = getWorkoutBuilderUpdatePlan(
      [bench, row],
      [adjustedBench, untouchedRow]
    );

    expect(plan.deleteIds).toEqual(['workout-exercise-1']);
    expect(plan.exercisesToInsert).toEqual([adjustedBench]);
    expect(plan.exercisesToUpdate).toEqual([
      { id: 'workout-exercise-2', exercise: untouchedRow },
    ]);
  });

  it('preserves completed actuals when the saved target still matches the plan', () => {
    const row = existingExercise('workout-exercise-1', 'row', 0, 10, true);
    row.workout_sets[0].weight = 15;
    row.workout_sets[0].target_reps = 10;
    row.workout_sets[0].target_weight = 0;
    const plannedRow = editedExercise(row.id, row.exercise_id, 0, 10);
    plannedRow.sets[0].weight = 0;

    const plan = getWorkoutBuilderUpdatePlan([row], [plannedRow]);

    expect(plan.deleteIds).toEqual([]);
    expect(plan.exercisesToInsert).toEqual([]);
    expect(plan.exercisesToUpdate).toEqual([{ id: row.id, exercise: plannedRow }]);
  });
});

describe('fetchWorkoutBuilderExercises', () => {
  it('retains the persisted workout exercise id needed to preserve completion', async () => {
    const workoutExercisesQuery: any = {};
    workoutExercisesQuery.select = jest.fn(() => workoutExercisesQuery);
    workoutExercisesQuery.eq = jest.fn(() => workoutExercisesQuery);
    workoutExercisesQuery.order = jest.fn().mockResolvedValue({
      data: [
        {
          id: 'workout-exercise-1',
          exercise_id: 'bench',
          order: 0,
          exercise: {
            id: 'bench',
            name: 'Bench Press',
            target_muscle: 'Chest',
            exercise_type: 'strength',
            track_laps: false,
          },
          workout_sets: [
            {
              set_number: 1,
              reps: 8,
              weight: 100,
              target_reps: 10,
              target_weight: 0,
              intensity_type: 'normal',
              completed: true,
            },
          ],
        },
      ],
      error: null,
    });

    const workoutQuery: any = {};
    workoutQuery.select = jest.fn(() => workoutQuery);
    workoutQuery.eq = jest.fn(() => workoutQuery);
    workoutQuery.single = jest.fn().mockResolvedValue({
      data: { date: '2026-09-25' },
      error: null,
    });

    jest.mocked(supabase.from).mockImplementation((table: string) =>
      table === 'workout_exercises' ? workoutExercisesQuery : workoutQuery
    );

    const result = await fetchWorkoutBuilderExercises('workout-1');

    expect(result.error).toBeNull();
    expect(result.data?.exercises[0]).toEqual(
      expect.objectContaining({
        workout_exercise_id: 'workout-exercise-1',
        exercise_id: 'bench',
      })
    );
    expect(result.data?.exercises[0].sets[0]).toEqual(expect.objectContaining({ reps: 10, weight: 0 }));
    expect(workoutExercisesQuery.select).toHaveBeenCalledWith(
      expect.stringContaining('id,')
    );
  });
});
