import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Dashboard from './index';
import { fetchWorkoutOverview } from '../services/workoutService';

const fireMousePointer = (target: Element, type: 'pointerdown' | 'pointerup', pointerId: number) => {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 20 });
  Object.defineProperties(event, { pointerType: { value: 'mouse' }, pointerId: { value: pointerId } });
  fireEvent(target, event);
};

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock('../components/WorkoutButton', () => ({
  WorkoutButton: ({ label, onClick }: any) => (
    <button onClick={onClick} type="button">{label}</button>
  ),
}));

jest.mock('../components/WorkoutCard', () => ({
  WorkoutCard: ({ workout, variant }: any) => (
    <article data-testid="workout-card">
      {workout.name ?? workout.date}
      <button type="button">Details</button>
      {variant === 'future-workout' && <div className="workout-details__notes-editor" data-testid="inline-notes-resize" />}
      {variant === 'future-workout' && require('react-dom').createPortal(
        <div className="workout-details__notes-editor" data-testid="portal-notes-resize" />,
        globalThis.document.body
      )}
    </article>
  ),
}));

jest.mock('../components/TrainingDashboard', () => ({
  TrainingDashboard: ({ children }: any) => <>{children}</>,
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userId: 'user-1', loading: false }),
}));

jest.mock('../context/SystemAlertContext', () => ({
  useSystemAlerts: () => ({ showAlert: jest.fn() }),
}));

jest.mock('../services/workoutService', () => ({
  fetchAllCompletedWorkouts: jest.fn(),
  fetchWorkoutOverview: jest.fn(),
  getLocalDateString: () => '2026-09-20',
}));

jest.mock('../utils/workoutActions', () => ({
  confirmAndDeleteWorkout: jest.fn(),
}));

describe('Dashboard future workouts', () => {
  const renderDashboard = () => render(<Dashboard />);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('hides the future section while retaining the hero empty card', async () => {
    (fetchWorkoutOverview as jest.Mock).mockResolvedValue({
      data: { scheduled: [], completed: [], completedCount: 0 },
      error: null,
    });

    const { container } = renderDashboard();

    expect(await screen.findByRole('button', {
      name: 'Get started / plan your next workout',
    })).toHaveClass('empty-workout-card--hero');
    await waitFor(() => expect(screen.queryByText('Loading workouts...')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Future Workouts' })).not.toBeInTheDocument();
    expect(container.querySelector('.future-workouts')).toBeNull();
  });

  it('shows the future section when a scheduled workout exists', async () => {
    (fetchWorkoutOverview as jest.Mock).mockResolvedValue({
      data: {
        scheduled: [{ id: 'workout-1', name: 'Tomorrow', date: '2026-09-21', status: 'scheduled' }, { id: 'workout-2', name: 'Later', date: '2026-09-22', status: 'scheduled' }],
        completed: [],
        completedCount: 0,
      },
      error: null,
    });

    renderDashboard();

    expect(await screen.findByRole('heading', { name: 'Future Workouts' })).toBeInTheDocument();
    expect(screen.getAllByTestId('workout-card')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Future Workouts' }).closest('section')).toHaveAttribute(
      'aria-labelledby',
      'future-workouts-title'
    );
    expect(document.querySelector('.drag-future-workouts')).toHaveAttribute('tabindex', '0');
  });

  it('does not capture pointer input that begins on a workout action', async () => {
    (fetchWorkoutOverview as jest.Mock).mockResolvedValue({
      data: {
        scheduled: [{ id: 'workout-1', name: 'Tomorrow', date: '2026-09-21', status: 'scheduled' }, { id: 'workout-2', name: 'Later', date: '2026-09-22', status: 'scheduled' }],
        completed: [],
        completedCount: 0,
      },
      error: null,
    });

    renderDashboard();
    await screen.findByRole('heading', { name: 'Future Workouts' });
    const scroller = document.querySelector('.drag-future-workouts') as HTMLDivElement & {
      setPointerCapture: jest.Mock;
    };
    scroller.setPointerCapture = jest.fn();
    const detailsButton = scroller.querySelector('button') as HTMLButtonElement;

    fireEvent.pointerDown(detailsButton, { pointerType: 'mouse', button: 0, pointerId: 1 });
    fireEvent.click(detailsButton);

    expect(scroller.setPointerCapture).not.toHaveBeenCalled();
  });

  it('leaves notes resize grips alone, including notes rendered through a drawer portal', async () => {
    (fetchWorkoutOverview as jest.Mock).mockResolvedValue({
      data: { scheduled: [{ id: 'workout-1', name: 'Tomorrow', date: '2026-09-21', status: 'scheduled' }, { id: 'workout-2', name: 'Later', date: '2026-09-22', status: 'scheduled' }], completed: [], completedCount: 0 },
      error: null,
    });

    renderDashboard();
    await screen.findByRole('heading', { name: 'Future Workouts' });
    const scroller = document.querySelector('.drag-future-workouts') as HTMLDivElement & { setPointerCapture: jest.Mock };
    scroller.setPointerCapture = jest.fn();

    fireMousePointer(scroller.querySelector('[data-testid="workout-card"]')!, 'pointerdown', 1);
    expect(scroller.setPointerCapture).toHaveBeenCalledTimes(1);
    fireMousePointer(scroller.querySelector('[data-testid="workout-card"]')!, 'pointerup', 1);

    fireMousePointer(screen.getByTestId('inline-notes-resize'), 'pointerdown', 2);
    fireMousePointer(screen.getByTestId('portal-notes-resize'), 'pointerdown', 3);
    expect(scroller.setPointerCapture).toHaveBeenCalledTimes(1);
  });

  it('opens the next workout in the full-page details view', async () => {
    (fetchWorkoutOverview as jest.Mock).mockResolvedValue({
      data: {
        scheduled: [{ id: 'workout-1', name: 'Tomorrow', date: '2026-09-21', status: 'scheduled' }],
        completed: [],
        completedCount: 0,
      },
      error: null,
    });

    renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }));

    expect(mockNavigate).toHaveBeenCalledWith('/workout/workout-1?start=1');
  });
});
