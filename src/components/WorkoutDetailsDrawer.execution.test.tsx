import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkoutDetailsDrawer } from './WorkoutDetailsDrawer';
import { fetchOtherInProgressWorkout, fetchPreviousExercisePerformance, fetchWorkoutById, saveWorkout, updateWorkoutStatus } from '../services/workoutService';
import { Workout } from '../types/workout';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ userId: 'user-1', user: { user_metadata: {} } }) }));
jest.mock('../context/SystemAlertContext', () => ({ useSystemAlerts: () => ({ showAlert: jest.fn() }) }));
jest.mock('./Drawer', () => ({ Drawer: ({ children, isOpen }: any) => isOpen ? <aside>{children}</aside> : null }));
jest.mock('./WorkoutNotesEditor', () => ({ WorkoutNotesEditor: () => <div>Notes editor</div> }));
jest.mock('./WorkoutButton', () => ({ WorkoutButton: ({ label, onClick }: any) => <button type="button" onClick={onClick}>{label}</button> }));
jest.mock('../pages/active_workout', () => ({ ActiveWorkoutView: ({ workoutId, embedded, onLeave, onFinished }: any) => <div data-testid="active-workout" data-embedded={String(embedded)}>
  <span>{workoutId}</span><button type="button" onClick={onLeave}>Leave workout</button>
  <button type="button" onClick={() => onFinished({ ...mockWorkout, status: 'completed' })}>Finish Workout</button>
</div> }));
jest.mock('../services/workoutService', () => ({
  saveWorkout: jest.fn(), updateWorkoutStatus: jest.fn(), fetchWorkoutById: jest.fn(), duplicateWorkoutFromExercises: jest.fn(), fetchPreviousExercisePerformance: jest.fn(), fetchOtherInProgressWorkout: jest.fn(),
}));
jest.mock('../supabase/client', () => ({ supabase: { from: jest.fn() } }));

const mockWorkout: Workout = { id: 'workout-1', date: '2026-12-14', status: 'scheduled', workout_exercises: [{
  id: 'entry-1', exercise_id: 'bench', order: 0,
  exercise: { id: 'bench', name: 'Bench Press', target_muscle: 'Chest', exercise_type: 'strength' },
  workout_sets: [{ id: 'set-1', set_number: 1, reps: 8, weight: 100 }],
}] };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(saveWorkout).mockResolvedValue({ data: null, error: null });
  jest.mocked(updateWorkoutStatus).mockResolvedValue({ data: null, error: null });
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { ...mockWorkout, status: 'in_progress' }, error: null });
  jest.mocked(fetchPreviousExercisePerformance).mockImplementation(() => new Promise(() => {}));
  jest.mocked(fetchOtherInProgressWorkout).mockResolvedValue({ data: null, error: null });
});

it('opens execution in the drawer and returns to management without routing away', async () => {
  render(<WorkoutDetailsDrawer workout={mockWorkout} isOpen onClose={jest.fn()} onDelete={jest.fn()} onStatusChange={jest.fn()} onWorkoutUpdated={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(await screen.findByTestId('active-workout')).toHaveAttribute('data-embedded', 'true');
  expect(mockNavigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Leave workout' }));
  expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
  await waitFor(() => expect(fetchWorkoutById).toHaveBeenCalledWith({ workoutId: 'workout-1', userId: 'user-1' }));
});

it('returns to the completed summary in the drawer', async () => {
  const onWorkoutUpdated = jest.fn();
  render(<WorkoutDetailsDrawer workout={{ ...mockWorkout, status: 'in_progress' }} isOpen onClose={jest.fn()} onDelete={jest.fn()} onStatusChange={jest.fn()} onWorkoutUpdated={onWorkoutUpdated} />);
  expect(await screen.findByTestId('active-workout')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }));
  expect(screen.getByRole('combobox', { name: 'Workout status' })).toHaveValue('completed');
  expect(screen.queryByRole('region', { name: 'Workout start' })).not.toBeInTheDocument();
  expect(onWorkoutUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('opens an in-progress workout in the executor on each drawer opening', async () => {
  const workout = { ...mockWorkout, status: 'in_progress' };
  const props = { workout, onClose: jest.fn(), onDelete: jest.fn(), onStatusChange: jest.fn(), onWorkoutUpdated: jest.fn() };
  const { rerender } = render(<WorkoutDetailsDrawer {...props} isOpen />);
  expect(screen.getByTestId('active-workout')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Leave workout' }));
  expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
  rerender(<WorkoutDetailsDrawer {...props} isOpen={false} />);
  rerender(<WorkoutDetailsDrawer {...props} isOpen />);
  expect(screen.getByTestId('active-workout')).toBeInTheDocument();
});

