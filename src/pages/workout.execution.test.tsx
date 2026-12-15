import { fireEvent, render, screen } from '@testing-library/react';
import WorkoutRecap from './workout';
import { fetchWorkoutById } from '../services/workoutService';

jest.mock('react-router-dom', () => ({ useParams: () => ({ id: 'workout-1' }), useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ userId: 'user-1', loading: false }) }));
jest.mock('../context/SystemAlertContext', () => ({ useSystemAlerts: () => ({ showAlert: jest.fn(), dismissAlertGroup: jest.fn() }) }));
jest.mock('../services/workoutService', () => ({ fetchWorkoutById: jest.fn(), saveWorkout: jest.fn() }));
jest.mock('./active_workout', () => ({ ActiveWorkoutView: ({ onLeave }: any) => <div data-testid="executor"><button onClick={onLeave}>Pause Workout</button></div> }));
jest.mock('../components/WorkoutManagement', () => ({ WorkoutManagement: () => <div data-testid="planner">Workout planner</div> }));

it('opens an in-progress workout in the executor and lets Pause show the planner', async () => {
  jest.mocked(fetchWorkoutById).mockResolvedValue({ data: { id: 'workout-1', date: '2026-12-14', status: 'in_progress', workout_exercises: [] }, error: null });
  render(<WorkoutRecap />);

  expect(await screen.findByTestId('executor')).toBeInTheDocument();
  expect(screen.queryByTestId('planner')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pause Workout' }));
  expect(await screen.findByTestId('planner')).toBeInTheDocument();
});
