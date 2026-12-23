import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkoutManagement } from './WorkoutManagement';
import { fetchOtherInProgressWorkout, fetchPreviousExercisePerformance, saveWorkout, updateWorkoutStatus } from '../services/workoutService';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ userId: 'user-1', user: { user_metadata: {} } }) }));
jest.mock('../context/SystemAlertContext', () => ({ useSystemAlerts: () => ({ showAlert: jest.fn() }) }));
jest.mock('./WorkoutNotesEditor', () => ({ WorkoutNotesEditor: () => <div>Notes editor</div> }));
jest.mock('../services/workoutService', () => ({ saveWorkout: jest.fn(), updateWorkoutStatus: jest.fn(), duplicateWorkoutFromExercises: jest.fn(), fetchPreviousExercisePerformance: jest.fn(), fetchOtherInProgressWorkout: jest.fn() }));
jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchPreviousExercisePerformance).mockImplementation(() => new Promise(() => {}));
  jest.mocked(fetchOtherInProgressWorkout).mockResolvedValue({ data: null, error: null });
});

it('lets the user change a workout status directly', async () => {
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  const onStatusChange = jest.fn();
  render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status="scheduled" exercises={[]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={onStatusChange} onDelete={jest.fn()} />);

  fireEvent.change(screen.getByRole('combobox', { name: 'Workout status' }), { target: { value: 'completed' } });
  await waitFor(() => expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'completed' }));
  expect(onStatusChange).toHaveBeenCalledWith('completed');
  expect(fetchOtherInProgressWorkout).not.toHaveBeenCalled();
});

it('asks how to close the active workout before manually setting another in progress', async () => {
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  jest.mocked(fetchOtherInProgressWorkout)
    .mockResolvedValueOnce({ data: { id: 'other-1', date: '2026-12-14' }, error: null })
    .mockResolvedValueOnce({ data: { id: 'other-1', date: '2026-12-14' }, error: null })
    .mockResolvedValueOnce({ data: null, error: null });
  const onStatusChange = jest.fn();
  const onOtherWorkoutStatusChange = jest.fn();
  render(<WorkoutManagement workoutId="workout-2" date="2026-12-15" status="scheduled" exercises={[]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={onStatusChange} onOtherWorkoutStatusChange={onOtherWorkoutStatusChange} onDelete={jest.fn()} />);

  fireEvent.change(screen.getByRole('combobox', { name: 'Workout status' }), { target: { value: 'in_progress' } });
  expect(await screen.findByRole('dialog', { name: 'Close active Workout?' })).toHaveTextContent("You have a workout from 12/14/2026 that's in progress, what would you like to do?");
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(updateWorkoutStatus).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('combobox', { name: 'Workout status' }), { target: { value: 'in_progress' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Mark Scheduled' }));
  await waitFor(() => expect(updateWorkoutStatus).toHaveBeenNthCalledWith(2, { workoutId: 'workout-2', userId: 'user-1', status: 'in_progress' }));
  expect(updateWorkoutStatus).toHaveBeenNthCalledWith(1, { workoutId: 'other-1', userId: 'user-1', status: 'scheduled' });
  expect(onOtherWorkoutStatusChange).toHaveBeenCalledWith('other-1', 'scheduled');
  expect(onStatusChange).toHaveBeenCalledWith('in_progress');
});

it('resolves an existing active workout before Start opens execution', async () => {
  jest.mocked(saveWorkout).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  jest.mocked(fetchOtherInProgressWorkout)
    .mockResolvedValueOnce({ data: { id: 'other-1', date: '2026-12-14' }, error: null })
    .mockResolvedValueOnce({ data: null, error: null });
  const onStartExecution = jest.fn();
  render(<WorkoutManagement workoutId="workout-2" date="2026-12-15" status="scheduled" exercises={[{
    id: 'entry-1', exercise_id: 'bench', order: 0,
    exercise: { id: 'bench', name: 'Bench Press', target_muscle: 'Chest', exercise_type: 'strength' },
    workout_sets: [{ id: 'set-1', set_number: 1, reps: 8, weight: 100 }],
  }]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} onStartExecution={onStartExecution} />);

  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByRole('dialog', { name: 'Close active Workout?' })).toBeInTheDocument();
  expect(saveWorkout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Mark Completed' }));
  await waitFor(() => expect(onStartExecution).toHaveBeenCalledTimes(1));
  expect(updateWorkoutStatus).toHaveBeenNthCalledWith(1, { workoutId: 'other-1', userId: 'user-1', status: 'completed' });
  expect(updateWorkoutStatus).toHaveBeenNthCalledWith(2, { workoutId: 'workout-2', userId: 'user-1', status: 'in_progress' });
  expect(saveWorkout).toHaveBeenCalledWith(expect.objectContaining({ workoutId: 'workout-2', onlyExistingSets: true }));
});

it('shows previous exercise and set results in workout planning, including extra historical sets', async () => {
  jest.mocked(fetchPreviousExercisePerformance).mockResolvedValue({ data: { bench: { date: '2026-12-01', sets: [
    { set_number: 1, completed: true, reps: 7, weight: 95 },
    { set_number: 2, completed: true, reps: 6, weight: 90 },
  ] } }, error: null });
  render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status="scheduled" exercises={[{
    id: 'entry-1', exercise_id: 'bench', order: 0,
    exercise: { id: 'bench', name: 'Bench Press', target_muscle: 'Chest', exercise_type: 'strength' },
    workout_sets: [{ id: 'set-1', set_number: 1, reps: 8, weight: 100 }],
  }]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} />);

  await waitFor(() => expect(fetchPreviousExercisePerformance).toHaveBeenCalledWith({ userId: 'user-1', workoutId: 'workout-1', date: '2026-12-14', exerciseIds: ['bench'] }));
  expect(await screen.findByText('Last Trained: 12/01/2026')).toBeInTheDocument();
  expect(screen.getByText('Previous: 7 reps · 95 LBS')).toBeInTheDocument();
  const extra = screen.getByText('1 additional set in previous workout');
  fireEvent.click(extra);
  expect(screen.getByText('Set 2: 6 reps · 90 LBS')).toBeInTheDocument();
});

it('starts the same workout after persisting prescribed targets', async () => {
  jest.mocked(saveWorkout).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  const onStatusChange = jest.fn();
  render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status="scheduled" notes="" exercises={[{
    id: 'entry-1', exercise_id: 'bench', order: 0,
    exercise: { id: 'bench', name: 'Bench Press', target_muscle: 'Chest', exercise_type: 'strength' },
    workout_sets: [{ id: 'set-1', set_number: 1, reps: 8, weight: 0 }],
  }]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={onStatusChange} onDelete={jest.fn()} />);

  expect(screen.queryByRole('button', { name: /complete set/i })).not.toBeInTheDocument();
  expect(screen.getByText('1 set · 8 reps · up to 0 LBS')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(saveWorkout).toHaveBeenCalledWith(expect.objectContaining({
    workoutId: 'workout-1', onlyExistingSets: true,
    exercises: [expect.objectContaining({ workout_sets: [expect.objectContaining({ target_reps: 8, target_weight: 0 })] })],
  })));
  expect(updateWorkoutStatus).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1', status: 'in_progress' });
  expect(onStatusChange).toHaveBeenCalledWith('in_progress');
  expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1/active');
});

it('starts from the Home action through the existing activation flow', async () => {
  jest.mocked(saveWorkout).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  render(<WorkoutManagement autoStart workoutId="workout-1" date="2026-12-14" status="scheduled" exercises={[]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} />);

  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1/active'));
  expect(fetchOtherInProgressWorkout).toHaveBeenCalledTimes(1);
  expect(saveWorkout).toHaveBeenCalledWith(expect.objectContaining({ workoutId: 'workout-1', onlyExistingSets: true }));
});

it.each(['completed', ' Completed '])('hides the Start card for a %s workout and shows recorded results', status => {
  render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status={status} exercises={[{
    id: 'entry-1', exercise_id: 'bench', order: 0,
    exercise: { id: 'bench', name: 'Bench Press', target_muscle: 'Chest', exercise_type: 'strength' },
    workout_sets: [{ id: 'set-1', set_number: 1, completed: true, reps: 8, weight: 100 }],
  }]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} />);

  expect(screen.queryByRole('region', { name: 'Workout start' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^(start|resume)$/i })).not.toBeInTheDocument();
  expect(screen.getByText(/Recorded: 8 reps · 100 LBS/)).toBeInTheDocument();
});

it('uses saved values as targets for unfinished legacy sets without treating completed actuals as targets', () => {
  render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status="in_progress" exercises={[{
    id: 'entry-1', exercise_id: 'row', order: 0,
    exercise: { id: 'row', name: 'Lying DB Row', target_muscle: 'Back', exercise_type: 'strength' },
    workout_sets: [
      { id: 'set-1', set_number: 1, completed: true, reps: 10, weight: 15, target_reps: null, target_weight: null },
      { id: 'set-2', set_number: 2, completed: false, reps: 10, weight: 0, target_reps: null, target_weight: null },
    ],
  }]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} />);

  expect(screen.getByText('10 reps · 0 LBS')).toBeInTheDocument();
  expect(screen.getByText('Target not recorded')).toBeInTheDocument();
});

it('opens More actions above the button when the drawer has too little space below', () => {
  const { container } = render(<div className="drawer-content"><WorkoutManagement workoutId="workout-1" date="2026-12-14" status="scheduled" exercises={[]} onDateChange={jest.fn()} onSave={jest.fn()} onStatusChange={jest.fn()} onDelete={jest.fn()} /></div>);
  const drawer = container.querySelector('.drawer-content')!;
  const details = container.querySelector('.workout-management__more') as HTMLDetailsElement;
  const summary = details.querySelector('summary')!;
  const menu = details.querySelector('.workout-management__more-menu')!;
  jest.spyOn(drawer, 'getBoundingClientRect').mockReturnValue({ bottom: 400 } as DOMRect);
  jest.spyOn(summary, 'getBoundingClientRect').mockReturnValue({ bottom: 370 } as DOMRect);
  jest.spyOn(menu, 'getBoundingClientRect').mockReturnValue({ height: 170 } as DOMRect);

  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(details).toHaveAttribute('data-placement', 'above');
});

it('closes More actions when clicking outside while keeping inside clicks available', () => {
  const onSave = jest.fn().mockResolvedValue(true);
  const { container } = render(<WorkoutManagement workoutId="workout-1" date="2026-12-14" status="scheduled" exercises={[]} onDateChange={jest.fn()} onSave={onSave} onStatusChange={jest.fn()} onDelete={jest.fn()} />);
  const details = container.querySelector('.workout-management__more') as HTMLDetailsElement;
  details.open = true;
  fireEvent.click(details.querySelector('.workout-management__more-menu')!);
  expect(details.open).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(details.open).toBe(false);
  expect(onSave).toHaveBeenCalledTimes(1);
});
