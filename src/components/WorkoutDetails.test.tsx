import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkoutDetails } from './WorkoutDetails';
import { WorkoutExercise } from '../types/workout';
import {
  insertWorkoutSet,
  updateWorkoutSetCompletion,
  updateWorkoutStatus,
} from '../services/workoutService';

jest.mock(
  'react-router-dom',
  () => ({ useNavigate: () => jest.fn() }),
  { virtual: true }
);

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { user_metadata: { distance_system: 'metric', weight_system: 'metric' } },
    userId: 'user-1',
    loading: false,
  }),
}));

jest.mock('../services/workoutService', () => ({
  deleteWorkoutSet: jest.fn(),
  duplicateWorkoutFromExercises: jest.fn(),
  insertWorkoutSet: jest.fn(),
  updateWorkoutSetCompletion: jest.fn(),
  updateWorkoutStatus: jest.fn(),
}));

jest.mock('./WorkoutButton', () => ({
  WorkoutButton: ({ label, onClick, disabled, intent }: any) => (
    <button type="button" onClick={onClick} disabled={disabled} data-intent={intent}>{label}</button>
  ),
}));

const cardioExercise = (trackLaps: boolean): WorkoutExercise => ({
  id: 'workout-exercise-1',
  exercise_id: 'exercise-1',
  order: 0,
  exercise: {
    id: 'exercise-1',
    name: 'Running',
    target_muscle: 'Full Body',
    exercise_type: 'cardio',
    default_distance_unit: 'km',
    track_laps: trackLaps,
  },
  workout_sets: [
    {
      id: 'set-1',
      set_number: 1,
      duration_seconds: 1800,
      distance_value: 4.1,
      distance_unit: 'km',
    },
  ],
});

const strengthExercise: WorkoutExercise = {
  id: 'workout-exercise-2',
  exercise_id: 'exercise-2',
  order: 1,
  exercise: {
    id: 'exercise-2',
    name: 'Bench Press',
    target_muscle: 'Chest',
    exercise_type: 'strength',
  },
  workout_sets: [
    {
      id: 'set-2',
      set_number: 1,
      reps: 10,
      weight: 20,
    },
  ],
};

const renderDetails = (
  exercise: WorkoutExercise | WorkoutExercise[],
  fullPage = false
) =>
  render(
    <WorkoutDetails
      fullPage={fullPage}
      workoutId="workout-1"
      date="2026-09-19"
      status="scheduled"
      exercises={Array.isArray(exercise) ? exercise : [exercise]}
      onDateChange={jest.fn()}
      onSave={jest.fn().mockResolvedValue(true)}
      onStatusChange={jest.fn()}
      onExercisesChange={jest.fn()}
      onDelete={jest.fn()}
    />
  );

describe('WorkoutDetails layout', () => {
  it('identifies the full-page view separately from the drawer', () => {
    const drawerView = renderDetails(strengthExercise);
    expect(drawerView.container.firstChild).not.toHaveClass(
      'workout-details--full-page'
    );
    drawerView.unmount();

    const fullPageView = renderDetails(strengthExercise, true);
    expect(fullPageView.container.firstChild).toHaveClass(
      'workout-details--full-page'
    );
  });

  it('keeps exercises and training summaries in reading order', () => {
    renderDetails(strengthExercise, true);

    const exercises = screen.getByRole('heading', { name: 'Exercises' });
    const muscleSets = screen.getByRole('heading', { name: 'Sets by Muscle Group' });
    const exerciseSets = screen.getByRole('heading', { name: 'Sets by Exercise' });

    expect(exercises.compareDocumentPosition(muscleSets)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(muscleSets.compareDocumentPosition(exerciseSets)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('uses spinner-free text fields with a decimal keyboard hint', () => {
    const { container } = renderDetails(strengthExercise);
    const inputs = container.querySelectorAll('.workout-details__numeric-input');

    expect(inputs).toHaveLength(2);
    inputs.forEach(input => {
      expect(input).toHaveAttribute('type', 'text');
      expect(input).toHaveAttribute('inputmode', 'decimal');
    });
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('places uppercase metric labels below their fields', () => {
    const { container } = renderDetails(strengthExercise);
    const fields = container.querySelectorAll('.workout-details__section--exercises .metric-field');

    expect(fields).toHaveLength(2);
    expect(fields[0]).toHaveTextContent('REPS');
    expect(fields[1]).toHaveTextContent('KG');
    fields.forEach(field => {
      expect(field.firstElementChild).toHaveClass('metric-field__control');
      expect(field.lastElementChild).toHaveClass('metric-field__label');
    });
  });

  it('does not offer the retired workout runner action', () => {
    renderDetails(strengthExercise, true);

    expect(screen.queryByRole('button', { name: 'Start Workout' })).not.toBeInTheDocument();
  });
});

describe('WorkoutDetails completion', () => {
  beforeEach(() => {
    jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  });

  it('saves changes before marking the workout completed', async () => {
    const onSave = jest.fn().mockResolvedValue(true);
    const onStatusChange = jest.fn();
    render(
      <WorkoutDetails
        fullPage
        workoutId="workout-1"
        date="2026-09-19"
        status="scheduled"
        exercises={[strengthExercise]}
        onDateChange={jest.fn()}
        onSave={onSave}
        onStatusChange={onStatusChange}
        onExercisesChange={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    const completeButton = screen.getByRole('button', { name: 'Mark Completed' });
    expect(completeButton).toHaveAttribute('data-intent', 'positive');
    fireEvent.click(completeButton);

    await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('completed'));
    expect(onSave).toHaveBeenCalledWith({ announceSuccess: false });
    expect(updateWorkoutStatus).toHaveBeenCalledWith({
      workoutId: 'workout-1',
      userId: 'user-1',
      status: 'completed',
    });
    expect(onSave.mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(updateWorkoutStatus).mock.invocationCallOrder[0]
    );
  });

  it('does not complete the workout when saving fails', async () => {
    const onSave = jest.fn().mockResolvedValue(false);
    render(
      <WorkoutDetails
        fullPage
        workoutId="workout-1"
        date="2026-09-19"
        status="scheduled"
        exercises={[strengthExercise]}
        onDateChange={jest.fn()}
        onSave={onSave}
        onStatusChange={jest.fn()}
        onExercisesChange={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mark Completed' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(updateWorkoutStatus).not.toHaveBeenCalled();
  });

  it('does not report completion when the status update fails', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(updateWorkoutStatus).mockResolvedValueOnce({
      data: null,
      error: 'status update failed',
    });
    const onStatusChange = jest.fn();
    render(
      <WorkoutDetails
        fullPage
        workoutId="workout-1"
        date="2026-09-19"
        status="scheduled"
        exercises={[strengthExercise]}
        onDateChange={jest.fn()}
        onSave={jest.fn().mockResolvedValue(true)}
        onStatusChange={onStatusChange}
        onExercisesChange={jest.fn()}
        onDelete={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mark Completed' }));

    await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalled());
    expect(onStatusChange).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe('WorkoutDetails cardio controls', () => {
  it('uses the configured unit without segment controls when laps are disabled', () => {
    renderDetails(cardioExercise(false));

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Segment' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Segment 1:/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/DIST \(KM\)/)).toHaveLength(2);
  });

  it('shows segment controls when laps are enabled', () => {
    renderDetails(cardioExercise(true));

    expect(screen.getByRole('button', { name: 'Add Segment' })).toBeInTheDocument();
    expect(screen.getByText(/Segment 1:/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});

describe('WorkoutDetails set completion', () => {
  beforeEach(() => {
    jest.mocked(updateWorkoutSetCompletion).mockResolvedValue({ data: null, error: null });
  });

  it('persists and reports a completed strength set', async () => {
    const onExercisesChange = jest.fn();
    const onPersistedExercisesChange = jest.fn();
    render(
      <WorkoutDetails
        workoutId="workout-1"
        date="2026-09-19"
        status="scheduled"
        exercises={[strengthExercise]}
        onDateChange={jest.fn()}
        onSave={jest.fn().mockResolvedValue(true)}
        onStatusChange={jest.fn()}
        onExercisesChange={onExercisesChange}
        onPersistedExercisesChange={onPersistedExercisesChange}
        onDelete={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mark completed set 1' }));

    await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({
      setId: 'set-2',
      completed: true,
    }));
    expect(onExercisesChange).toHaveBeenCalledWith([
      expect.objectContaining({
        workout_sets: [expect.objectContaining({ id: 'set-2', completed: true })],
      }),
    ]);
    expect(onPersistedExercisesChange).toHaveBeenCalledWith([
      expect.objectContaining({
        workout_sets: [expect.objectContaining({ id: 'set-2', completed: true })],
      }),
    ]);
  });

  it('allows cardio segments to be marked incomplete', async () => {
    const onExercisesChange = jest.fn();
    const cardio = cardioExercise(true);
    cardio.workout_sets[0].completed = true;
    render(
      <WorkoutDetails
        workoutId="workout-1"
        date="2026-09-19"
        status="scheduled"
        exercises={[cardio]}
        onDateChange={jest.fn()}
        onSave={jest.fn().mockResolvedValue(true)}
        onStatusChange={jest.fn()}
        onExercisesChange={onExercisesChange}
        onDelete={jest.fn()}
      />
    );

    const completionButton = screen.getByRole('button', { name: 'Mark incomplete segment 1' });
    expect(completionButton).toHaveTextContent('✓');
    fireEvent.click(completionButton);

    await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({
      setId: 'set-1',
      completed: false,
    }));
  });
});

describe('WorkoutDetails training summaries', () => {
  it('shows only the cardio summary for a cardio-only workout', () => {
    const running = cardioExercise(false);
    running.workout_sets[0].duration_seconds = 1200;
    running.exercise!.target_muscle = 'Legs';
    const biking: WorkoutExercise = {
      ...cardioExercise(false),
      id: 'workout-exercise-3',
      exercise_id: 'exercise-3',
      exercise: {
        ...cardioExercise(false).exercise!,
        id: 'exercise-3',
        name: 'Biking',
        target_muscle: 'Legs',
      },
      workout_sets: [
        {
          id: 'set-3',
          set_number: 1,
          duration_seconds: 3600,
          distance_value: 12,
          distance_unit: 'km',
        },
      ],
    };

    renderDetails([running, biking]);

    expect(screen.queryByRole('heading', { name: 'Sets by Muscle Group' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sets by Exercise' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cardio Summary' })).toBeInTheDocument();
    expect(screen.getByText('Running: Legs → 20 minutes')).toBeInTheDocument();
    expect(screen.getByText('Biking: Legs → 60 minutes')).toBeInTheDocument();
  });

  it('shows strength and cardio summaries for a mixed workout', () => {
    renderDetails([strengthExercise, cardioExercise(false)]);

    expect(screen.getByRole('heading', { name: 'Sets by Muscle Group' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sets by Exercise' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cardio Summary' })).toBeInTheDocument();
    expect(screen.getByText('Chest: 1 set')).toBeInTheDocument();
    expect(screen.getByText('Bench Press: 1 set')).toBeInTheDocument();
    expect(screen.getByText('Running: Full Body → 30 minutes')).toBeInTheDocument();
  });

  it('shows only strength summaries for a strength-only workout', () => {
    renderDetails(strengthExercise);

    expect(screen.getByRole('heading', { name: 'Sets by Muscle Group' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sets by Exercise' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cardio Summary' })).not.toBeInTheDocument();
  });
});


describe('WorkoutDetails next set', () => {
  beforeEach(() => {
    jest.mocked(updateWorkoutSetCompletion).mockReset();
    jest.mocked(updateWorkoutSetCompletion).mockResolvedValue({ data: null, error: null });
  });

  it('shows read-only metrics in workout order and skips without completing', () => {
    renderDetails([strengthExercise, cardioExercise(true)], true);
    const section = screen.getByRole('region', { name: /^Next Set:/ });
    expect(within(section).getByRole('heading', { name: 'Next Set: Running (Set 1)' })).toBeInTheDocument();
    expect(within(section).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(section).getByText('MIN')).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Skip Set' }));
    expect(within(section).getByRole('heading', { name: `Next Set: ${strengthExercise.exercise!.name} (Set 1)` })).toBeInTheDocument();
    expect(updateWorkoutSetCompletion).not.toHaveBeenCalled();
    fireEvent.click(within(section).getByRole('button', { name: 'Skip Set' }));
    expect(within(section).getByRole('heading', { name: 'Next Set: Running (Set 1)' })).toBeInTheDocument();
  });

  it('persists completion of the displayed set', async () => {
    renderDetails(strengthExercise, true);
    fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
    await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({
      setId: strengthExercise.workout_sets[0].id, completed: true,
    }));
  });

  it('marks all pending sets complete, including skipped sets', async () => {
    renderDetails([strengthExercise, cardioExercise(true)], true);
    fireEvent.click(screen.getByRole('button', { name: 'Skip Set' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark All Complete' }));
    await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledTimes(2));
    expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-1', completed: true });
    expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({
      setId: strengthExercise.workout_sets[0].id, completed: true,
    });
  });

  it('shows a completed state when no incomplete sets remain', () => {
    renderDetails({ ...strengthExercise, workout_sets: strengthExercise.workout_sets.map(set => ({ ...set, completed: true })) });
    expect(screen.getByText('All sets complete!')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete Set' })).not.toBeInTheDocument();
  });
});


describe('WorkoutDetails adding sets', () => {
  beforeEach(() => {
    jest.mocked(insertWorkoutSet).mockReset();
    jest.mocked(insertWorkoutSet).mockResolvedValue({ data: { id: 'new-set', set_number: 3 }, error: null });
  });

  it('copies reps and weight from the highest numbered set, regardless of array order', async () => {
    renderDetails({ ...strengthExercise, workout_sets: [
      { id: 'last', set_number: 2, reps: 12, weight: 45 },
      { id: 'first', set_number: 1, reps: 8, weight: 20 },
    ] });
    fireEvent.click(screen.getByRole('button', { name: 'Add Set' }));
    await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({
      setNumber: 3, reps: 12, weight: 45,
    })));
  });

  it('preserves zero values from the last set', async () => {
    renderDetails({ ...strengthExercise, workout_sets: [{ set_number: 1, reps: 0, weight: 0 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Add Set' }));
    await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({ reps: 0, weight: 0 })));
  });

  it('uses defaults when the exercise has no sets', async () => {
    renderDetails({ ...strengthExercise, workout_sets: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Add Set' }));
    await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({ setNumber: 1, reps: 8, weight: 0 })));
  });

  it('copies duration, distance and units when adding a cardio segment', async () => {
    renderDetails(cardioExercise(true));
    fireEvent.click(screen.getByRole('button', { name: 'Add Segment' }));
    await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({
      setNumber: 2, durationSeconds: 1800, distanceValue: 4.1, distanceUnit: 'km', reps: null, weight: null,
    })));
  });
});


test('offers workout completion in the banner after the final set is complete', async () => {
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  renderDetails({ ...strengthExercise, workout_sets: strengthExercise.workout_sets.map(set => ({ ...set, completed: true })) }, true);
  const banner = screen.getByRole('region', { name: 'Next Set' });
  const button = within(banner).getByRole('button', { name: 'Complete Workout' });
  expect(button).toHaveAttribute('data-intent', 'positive');
  fireEvent.click(button);
  await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'completed' }));
});

test('does not offer banner completion while sets remain or the workout has no sets', () => {
  const view = renderDetails(strengthExercise, true);
  expect(screen.queryByRole('button', { name: 'Complete Workout' })).not.toBeInTheDocument();
  view.unmount();
  renderDetails({ ...strengthExercise, workout_sets: [] }, true);
  expect(screen.queryByRole('button', { name: 'Complete Workout' })).not.toBeInTheDocument();
});
