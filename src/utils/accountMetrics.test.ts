import {
  getBlockTrainingOutcomes,
  getStrengthSetCount,
  getWeekStartDateKey,
  getWeeklySummary,
} from './accountMetrics';

const strengthExercise = {
  sets: 2,
  reps: 10,
  weight: 100,
  exercise: {
    name: 'Bench Press',
    target_muscle: 'Chest',
    exercise_type: 'strength' as const,
  },
  workout_sets: [
    { set_number: 1, reps: 10, weight: 100 },
    { set_number: 2, reps: 8, weight: 110 },
  ],
};

test('finds the configured beginning of the week', () => {
  const friday = new Date(2026, 8, 18, 12);
  expect(getWeekStartDateKey(1, friday)).toBe('2026-09-14');
  expect(getWeekStartDateKey(0, friday)).toBe('2026-09-13');
});

test('block outcomes use completed sets within the effective range and count unique days', () => {
  const completed = { id: 'one', date: '2026-09-18', status: 'completed', workout_exercises: [
    { ...strengthExercise, workout_sets: [{ set_number: 1, completed: true }, { set_number: 2, completed: false }] },
    { sets: 1, reps: null, weight: null, exercise: { name: 'Run', target_muscle: 'Cardio', exercise_type: 'cardio' as const }, workout_sets: [{ set_number: 1, completed: true, duration_seconds: 600 }] },
  ] };
  const cancelled = { ...completed, id: 'cancelled', status: 'cancelled' };
  const outside = { ...completed, id: 'outside', date: '2026-09-20' };
  const outcome = getBlockTrainingOutcomes([completed, cancelled, outside], '2026-09-01', '2026-09-18');
  expect(outcome.strengthDays).toBe(1);
  expect(outcome.strengthSets).toBe(1);
  expect(outcome.cardioSeconds).toBe(600);
  expect(outcome.muscleSets.get('Chest')).toBe(1);
});

test('counts actual strength sets without using reps or weight', () => {
  expect(getStrengthSetCount(strengthExercise)).toBe(2);
  expect(getStrengthSetCount({ ...strengthExercise, reps: 1, weight: 1 })).toBe(2);
});

test('does not count explicitly incomplete sets or cardio segments', () => {
  expect(getStrengthSetCount({ ...strengthExercise, workout_sets: [
    { set_number: 1, completed: true }, { set_number: 2, completed: false },
  ] })).toBe(1);
  expect(getStrengthSetCount({ ...strengthExercise, workout_sets: [
    { set_number: 1, completed: false }, { set_number: 2, completed: false },
  ] })).toBe(0);
  const summary = getWeeklySummary([{
    id: 'completed', date: '2026-09-18', workout_exercises: [
      { ...strengthExercise, workout_sets: [{ set_number: 1, completed: false }] },
      { sets: 2, reps: null, weight: null, exercise: { name: 'Run', target_muscle: 'Cardio', exercise_type: 'cardio' as const }, workout_sets: [
        { set_number: 1, completed: true, duration_seconds: 300 }, { set_number: 2, completed: false, duration_seconds: 900 },
      ] },
    ],
  }], '2026-09-14');
  expect(summary.strengthSets).toBe(0);
  expect(summary.cardioMinutes).toBe(5);
});

test('uses exercise-level totals only when legacy records lack set rows', () => {
  expect(getStrengthSetCount({ ...strengthExercise, workout_sets: undefined })).toBe(2);
  expect(getStrengthSetCount({ ...strengthExercise, workout_sets: [] })).toBe(0);
});

test('summarizes strength sets and cardio minutes for the current week', () => {
  const workouts = [
    {
      id: 'current',
      date: '2026-09-18',
      workout_exercises: [
        strengthExercise,
        {
          sets: 1,
          reps: null,
          weight: null,
          exercise: {
            name: 'Run',
            target_muscle: 'Cardio',
            exercise_type: 'cardio' as const,
          },
          workout_sets: [{ set_number: 1, duration_seconds: 1500 }],
        },
      ],
    },
    {
      id: 'previous',
      date: '2026-09-12',
      workout_exercises: [strengthExercise],
    },
  ];

  const summary = getWeeklySummary(workouts, '2026-09-14');
  expect(summary.workouts).toHaveLength(1);
  expect(summary.strengthSets).toBe(2);
  expect(summary.cardioMinutes).toBe(25);
});
