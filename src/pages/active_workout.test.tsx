import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ActiveWorkout, { ActiveWorkoutView } from './active_workout';
import { deleteWorkoutSet, fetchWorkoutById, insertWorkoutSet, renumberWorkoutSets, updateWorkoutSetCompletion, updateWorkoutSetPerformance, updateWorkoutStatus } from '../services/workoutService';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate, useParams: () => ({ id: 'workout-1' }) }), { virtual: true });
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ userId: 'user-1', user: { user_metadata: {} }, loading: false }) }));
jest.mock('../context/SystemAlertContext', () => ({ useSystemAlerts: () => ({ showAlert: jest.fn() }) }));
jest.mock('../components/WorkoutNotesEditor', () => ({ WorkoutNotesEditor: () => <div>Notes editor</div> }));
jest.mock('../services/workoutService', () => ({
  fetchWorkoutById: jest.fn(), updateWorkoutSetPerformance: jest.fn(),
  updateWorkoutSetCompletion: jest.fn(), updateWorkoutStatus: jest.fn(), updateWorkoutNotes: jest.fn(),
  insertWorkoutSet: jest.fn(), deleteWorkoutSet: jest.fn(), renumberWorkoutSets: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', notes: '', workout_exercises: [{ id: 'entry-1', exercise_id: 'bench', order: 0, exercise: { id: 'bench', name: 'Bench Press', exercise_type: 'strength', target_muscle: 'Chest' }, workout_sets: [{ id: 'set-1', set_number: 1, completed: false, reps: 8, weight: 100, target_reps: 8, target_weight: 100 }] }] }, error: null });
  jest.mocked(updateWorkoutSetPerformance).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutSetCompletion).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  jest.mocked(deleteWorkoutSet).mockResolvedValue({ data: null, error: null });
  jest.mocked(renumberWorkoutSets).mockResolvedValue({ data: null, error: null });
  jest.mocked(insertWorkoutSet).mockResolvedValue({ data: { id: 'set-3', set_number: 2, completed: false, reps: 8, weight: 100 }, error: null });
});

it('keeps execution focused on current values and persists edits before completing a set', async () => {
  render(<ActiveWorkout />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back to workout details' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Close workout' })).not.toBeInTheDocument();
  expect(document.querySelector('.active-workout__table-head')).not.toBeInTheDocument();
  expect(screen.queryByText(/Previous:/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Target:/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Set 1 weight' }), { target: { value: '105' } });
  fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
  await waitFor(() => expect(updateWorkoutSetPerformance).toHaveBeenCalledWith('set-1', { weight: 105 }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-1', completed: true }));
  expect(screen.getByRole('button', { name: 'Mark incomplete set 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByRole('button', { name: 'Finish Workout' })).toBeEnabled();
});

it('labels the reps input in uppercase without planning references', async () => {
  render(<ActiveWorkout />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  expect(screen.queryByText(/previous set/i)).not.toBeInTheDocument();
  expect(screen.getAllByText('REPS').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: 'Remove set 1' })).toBeInTheDocument();
});

it('finishes the existing workout and returns to its details', async () => {
  render(<ActiveWorkout />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Mark incomplete set 1' })).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }));
  await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'completed' }));
  expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1', { replace: true });
});

it('keeps embedded execution in its drawer on leave and finish', async () => {
  const onLeave = jest.fn();
  const onFinished = jest.fn();
  const { unmount } = render(<ActiveWorkoutView workoutId="workout-1" embedded onLeave={onLeave} onFinished={onFinished} />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  expect(document.querySelector('.active-workout--embedded')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pause Workout' }));
  await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
  expect(mockNavigate).not.toHaveBeenCalled();
  unmount();

  render(<ActiveWorkoutView workoutId="workout-1" embedded onFinished={onFinished} />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Mark incomplete set 1' })).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }));
  await waitFor(() => expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ id: 'workout-1', status: 'completed' })));
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('shows aligned back and close controls and keeps Add set at the bottom of the exercise', async () => {
  const onLeave = jest.fn();
  const onClose = jest.fn();
  render(<ActiveWorkoutView workoutId="workout-1" embedded onLeave={onLeave} onClose={onClose} />);
  const header = document.querySelector('.active-workout__header')!;
  expect(header.querySelectorAll('button')).toHaveLength(2);
  expect(header).not.toHaveTextContent('2026-12-14');
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  const exercise = document.querySelector('.active-workout__exercise')!;
  const addSet = screen.getByRole('button', { name: 'Add set' });
  expect(exercise.lastElementChild).toContainElement(addSet);
  expect(exercise.querySelector('.active-workout__set-number')).toHaveTextContent('Set 1:');
  expect(exercise.querySelector('.active-workout__set-number')?.tagName).toBe('SPAN');
  expect(exercise.querySelector('.active-workout__set-completion')).toBeInTheDocument();
  expect(exercise.querySelector('.active-workout__completion-indicator')).toBeInTheDocument();
  expect(exercise.querySelector('.active-workout__remove svg.lucide-minus')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
  expect(exercise.querySelector('.active-workout__identity')).toHaveTextContent('Chest');
  fireEvent.click(screen.getByRole('button', { name: 'Close workout' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(onLeave).not.toHaveBeenCalled();
});

it('skips to the next set and completes sets with the shared control', async () => {
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', workout_exercises: [{ id: 'entry-1', exercise_id: 'bench', order: 0, exercise: { id: 'bench', name: 'Bench Press', exercise_type: 'strength', target_muscle: 'Chest' }, workout_sets: [
    { id: 'set-1', set_number: 1, completed: false, reps: 8, weight: 100 },
    { id: 'set-2', set_number: 2, completed: false, reps: 8, weight: 100 },
  ] }] }, error: null });
  render(<ActiveWorkout />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: 'Set 1 weight' }).closest('.active-workout__set')).toHaveAttribute('aria-current', 'step');
  fireEvent.click(screen.getByRole('button', { name: 'Skip set' }));
  expect(screen.getByRole('progressbar', { name: 'Workout completion' })).toHaveAttribute('aria-valuenow', '50');
  expect(screen.getByRole('spinbutton', { name: 'Set 2 weight' }).closest('.active-workout__set')).toHaveAttribute('aria-current', 'step');
  expect(screen.getByText('Skipped')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-2', completed: true }));
  expect(screen.getByRole('progressbar', { name: 'Workout completion' })).toHaveAttribute('aria-valuenow', '100');
  expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByRole('button', { name: 'Finish Workout' })).toBeEnabled();
  fireEvent.focus(screen.getByRole('spinbutton', { name: 'Set 1 reps' }));
  expect(screen.getByRole('spinbutton', { name: 'Set 1 weight' }).closest('.active-workout__set')).not.toHaveAttribute('aria-current');
  fireEvent.click(screen.getByRole('button', { name: 'Mark completed set 1' }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-1', completed: true }));
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByRole('button', { name: 'Finish Workout' })).toBeEnabled());
});

it('finishes from the banner when the remaining set was skipped', async () => {
  const onFinished = jest.fn();
  render(<ActiveWorkoutView workoutId="workout-1" embedded onFinished={onFinished} />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  fireEvent.click(screen.getByRole('button', { name: 'Skip set' }));

  const banner = within(screen.getByRole('region', { name: 'Workout progress' }));
  expect(banner.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  expect(banner.getByRole('button', { name: 'Finish Workout' })).toBeEnabled();
  expect(updateWorkoutSetCompletion).not.toHaveBeenCalled();
  fireEvent.click(banner.getByRole('button', { name: 'Finish Workout' }));

  await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'completed' }));
  expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', workout_exercises: [expect.objectContaining({ workout_sets: [expect.objectContaining({ completed: false })] })] }));
  expect(updateWorkoutSetCompletion).not.toHaveBeenCalled();
});

it('keeps the summary on the current set while editing a different set', async () => {
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', workout_exercises: [{ id: 'entry-1', exercise_id: 'bench', order: 0, exercise: { id: 'bench', name: 'Bench Press', exercise_type: 'strength', target_muscle: 'Chest' }, workout_sets: [
    { id: 'set-1', set_number: 1, completed: false, reps: 8, weight: 100 },
    { id: 'set-2', set_number: 2, completed: false, reps: 10, weight: 110 },
  ] }] }, error: null });
  render(<ActiveWorkout />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  const secondReps = screen.getByRole('spinbutton', { name: 'Set 2 reps' });
  fireEvent.focus(secondReps);
  fireEvent.change(secondReps, { target: { value: '12' } });

  expect(screen.getByRole('spinbutton', { name: 'Set 1 weight' }).closest('.active-workout__set')).toHaveAttribute('aria-current', 'step');
  expect(secondReps.closest('.active-workout__set')).not.toHaveAttribute('aria-current');
  expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByText('Set 1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Complete Set' }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-1', completed: true }));
});

it('shows every exercise and lets users complete, undo, and edit out of order', async () => {
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', workout_exercises: [
    { id: 'entry-1', exercise_id: 'bench', order: 0, exercise: { id: 'bench', name: 'Bench Press', exercise_type: 'strength', target_muscle: 'Chest' }, workout_sets: [{ id: 'set-1', set_number: 1, completed: false, reps: 8, weight: 100 }] },
    { id: 'entry-2', exercise_id: 'run', order: 1, exercise: { id: 'run', name: 'Run', exercise_type: 'cardio', target_muscle: 'Cardio' }, workout_sets: [{ id: 'set-2', set_number: 1, completed: false, duration_seconds: 600, distance_value: 1, distance_unit: 'mi' }] },
  ] }, error: null });
  render(<ActiveWorkout />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Run' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Exercises' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Add set' })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Add segment' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mark completed segment 1' }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-2', completed: true }));
  expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByText('Bench Press')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mark incomplete segment 1' }));
  await waitFor(() => expect(updateWorkoutSetCompletion).toHaveBeenCalledWith({ setId: 'set-2', completed: false }));
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByText('Run')).toBeInTheDocument());
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Segment 1 minutes' }), { target: { value: '12' } });
  expect(within(screen.getByRole('region', { name: 'Workout progress' })).getByText('12')).toBeInTheDocument();
});

it('updates progress when a set is added or removed and pauses without completing', async () => {
  render(<ActiveWorkout />);
  expect(await screen.findByRole('heading', { name: 'Bench Press' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add set' }));
  await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({ workoutExerciseId: 'entry-1', setNumber: 2 })));
  await waitFor(() => expect(screen.getByRole('progressbar', { name: 'Workout completion' })).toHaveAttribute('aria-valuetext', '0 of 2 sets handled'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 2' }));
  await waitFor(() => expect(deleteWorkoutSet).toHaveBeenCalledWith({ setId: 'set-3' }));
  await waitFor(() => expect(screen.getByRole('progressbar', { name: 'Workout completion' })).toHaveAttribute('aria-valuetext', '0 of 1 sets handled'));
  fireEvent.click(screen.getByRole('button', { name: 'Pause Workout' }));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1'));
  expect(updateWorkoutStatus).not.toHaveBeenCalled();
});

it('renumbers remaining sets before adding a replacement for the first set', async () => {
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', workout_exercises: [{ id: 'entry-1', exercise_id: 'bench', order: 0, exercise: { id: 'bench', name: 'Bench Press', exercise_type: 'strength', target_muscle: 'Chest' }, workout_sets: [
    { id: 'set-1', set_number: 1, completed: false, reps: 8, weight: 100 },
    { id: 'set-2', set_number: 2, completed: false, reps: 10, weight: 110 },
  ] }] }, error: null });
  render(<ActiveWorkout />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 1' }));
  await waitFor(() => expect(renumberWorkoutSets).toHaveBeenCalledWith([expect.objectContaining({ id: 'set-2', set_number: 2 })]));
  await waitFor(() => expect(screen.getByText('Set 1:')).toBeInTheDocument());
  expect(screen.queryByText('Set 2:')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add set' }));
  await waitFor(() => expect(insertWorkoutSet).toHaveBeenCalledWith(expect.objectContaining({ workoutExerciseId: 'entry-1', setNumber: 2 })));
  await waitFor(() => expect(screen.getByText('Set 2:')).toBeInTheDocument());
});

it('waits for a pending performance save before pausing', async () => {
  let finishSave!: () => void;
  jest.mocked(updateWorkoutSetPerformance).mockImplementation(() => new Promise(resolve => {
    finishSave = () => resolve({ data: null, error: null });
  }));
  render(<ActiveWorkout />);
  await screen.findByRole('heading', { name: 'Bench Press' });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Set 1 weight' }), { target: { value: '105' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pause Workout' }));
  await waitFor(() => expect(updateWorkoutSetPerformance).toHaveBeenCalled());
  expect(mockNavigate).not.toHaveBeenCalled();
  finishSave();
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1'));
});

it('finishes without a warning when sets are incomplete', async () => {
  const confirm = jest.spyOn(window, 'confirm');
  try {
    render(<ActiveWorkout />);
    await screen.findByRole('heading', { name: 'Bench Press' });
    fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }));
    await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'completed' }));
    expect(confirm).not.toHaveBeenCalled();
  } finally {
    confirm.mockRestore();
  }
});
