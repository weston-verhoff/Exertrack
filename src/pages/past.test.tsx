import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PastWorkouts from './past';
import { fetchWorkoutOverview, fetchWorkoutsInDateRange, moveWorkouts } from '../services/workoutService';
import { fetchWorkoutExportData } from '../services/workoutExportService';
import { downloadTextFile } from '../utils/workoutExport';
import { fetchTrainingBlocks } from '../services/trainingBlockService';
import { getLocalDateKey } from '../utils/weightTracking';

const mockShowAlert = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });

jest.mock('../components/Layout', () => ({
  Layout: ({ children }: any) => <main>{children}</main>,
}));

jest.mock('../components/WorkoutButton', () => ({
  WorkoutButton: ({ label, loading, loadingLabel, onClick, disabled }: any) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {loading ? loadingLabel : label}
    </button>
  ),
}));

jest.mock('../components/WorkoutCard', () => ({
  WorkoutCard: () => <article>Workout</article>,
}));

jest.mock('../components/LoadingSkeletons', () => ({
  WorkoutCardSkeletonGrid: () => <div>Loading workouts</div>,
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    userId: 'user-1',
    user: { id: 'user-1', user_metadata: { start_of_week: 1 } },
    loading: false,
  }),
}));

jest.mock('../context/SystemAlertContext', () => ({
  useSystemAlerts: () => ({ showAlert: mockShowAlert }),
}));

jest.mock('../services/workoutService', () => ({
  fetchAllCompletedWorkouts: jest.fn(),
  deleteWorkouts: jest.fn(),
  fetchWorkoutOverview: jest.fn(),
  fetchWorkoutsInDateRange: jest.fn(),
  moveWorkouts: jest.fn(),
}));

jest.mock('../services/workoutExportService', () => ({
  fetchWorkoutExportData: jest.fn(),
}));

jest.mock('../services/trainingBlockService', () => ({
  fetchTrainingBlocks: jest.fn(),
}));

jest.mock('../utils/workoutExport', () => ({
  ...jest.requireActual('../utils/workoutExport'),
  downloadTextFile: jest.fn(),
}));

jest.mock('../utils/workoutActions', () => ({
  confirmAndDeleteWorkout: jest.fn(),
}));

describe('PastWorkouts export actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(fetchWorkoutOverview).mockResolvedValue({
      data: { scheduled: [], completed: [], completedCount: 0 },
      error: null,
    });
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({ data: [], error: null });
    jest.mocked(fetchTrainingBlocks).mockResolvedValue({ data: [], error: null });
  });

  it('opens one export drawer with every supported range', async () => {
    render(<PastWorkouts />);

    expect(screen.getByRole('button', { name: 'Plan a Workout' })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('More calendar actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    const drawer = screen.getByText('Export workouts').closest('aside');
    expect(drawer).not.toBeNull();
    const drawerQueries = within(drawer!);
    ['This week', 'Last 2 weeks', 'All workouts', 'Future workouts', 'Past workouts', 'Custom date range', 'Training block']
      .forEach(label => expect(drawerQueries.getByRole('radio', { name: label })).toBeInTheDocument());

    await waitFor(() => expect(fetchWorkoutOverview).toHaveBeenCalledWith({
      userId: 'user-1',
      includeTemplate: true,
    }));
  });

  it('exports this week when its only workout so far is in progress', async () => {
    jest.mocked(fetchWorkoutExportData).mockResolvedValue({ data: [{
      id: 'today-active', date: getLocalDateKey(), status: 'in_progress', workout_exercises: [],
    }] as any, error: null });
    render(<PastWorkouts />);
    fireEvent.click(screen.getByLabelText('More calendar actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const drawer = within(screen.getByText('Export workouts').closest('aside')!);
    fireEvent.click(drawer.getByRole('radio', { name: 'This week' }));
    fireEvent.click(drawer.getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(downloadTextFile).toHaveBeenCalledTimes(1));
    expect(mockShowAlert).not.toHaveBeenCalledWith('No workouts are available for this export.', expect.anything());
  });

  it('exports planned workouts from a future training block', async () => {
    jest.mocked(fetchTrainingBlocks).mockResolvedValue({ data: [{
      id: 'block-1', name: 'Future Phase', start_date: '2099-01-01', planned_end_date: '2099-02-01', effective_end_date: null,
    }] as any, error: null });
    const workout = (id: string, date: string, status: string, name: string) => ({
      id, date, status, workout_exercises: [{ exercise: { name, exercise_type: 'strength' }, workout_sets: [] }],
    });
    jest.mocked(fetchWorkoutExportData).mockResolvedValue({ data: [
      workout('planned', '2099-01-01', 'scheduled', 'Planned Curl'),
      workout('after', '2099-02-02', 'scheduled', 'After Curl'),
      workout('canceled', '2099-01-15', 'canceled', 'Canceled Curl'),
    ] as any, error: null });
    render(<PastWorkouts />);
    fireEvent.click(screen.getByLabelText('More calendar actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const drawer = within(screen.getByText('Export workouts').closest('aside')!);
    fireEvent.click(drawer.getByRole('radio', { name: 'Training block' }));
    await waitFor(() => expect(drawer.getByRole('option', { name: 'Future Phase (2099-01-01 – 2099-02-01)' })).toBeInTheDocument());
    fireEvent.change(drawer.getByRole('combobox', { name: 'Training block' }), { target: { value: 'block-1' } });
    fireEvent.click(drawer.getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(downloadTextFile).toHaveBeenCalledTimes(1));
    const exported = jest.mocked(downloadTextFile).mock.calls[0][0];
    expect(exported.filename).toBe('iwynfitness-block-future-phase-2099-01-01-to-2099-02-01.txt');
    expect(exported.content).toContain('Planned Curl');
    expect(exported.content).not.toContain('After Curl');
    expect(exported.content).not.toContain('Canceled Curl');
  });

  it('shows drawer progress and replaces export progress with a success alert', async () => {
    let finishExport!: (value: any) => void;
    jest.mocked(fetchWorkoutExportData).mockReturnValue(
      new Promise(resolve => {
        finishExport = resolve;
      })
    );
    render(<PastWorkouts />);

    fireEvent.click(screen.getByLabelText('More calendar actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const drawer = screen.getByText('Export workouts').closest('aside')!;
    const drawerQueries = within(drawer);
    fireEvent.click(drawerQueries.getByRole('radio', { name: 'Future workouts' }));
    fireEvent.click(drawerQueries.getByRole('button', { name: 'Export' }));

    expect(drawerQueries.getByRole('button', { name: 'Exporting...' })).toBeDisabled();
    expect(mockShowAlert).toHaveBeenCalledWith('Exporting planned workouts...', {
      replaceKey: 'workout-export',
      duration: 300000,
    });

    await act(async () => {
      finishExport({
        data: [{
          id: 'planned-1',
          date: '2099-01-01',
          status: 'scheduled',
          workout_exercises: [],
        }],
        error: null,
      });
    });

    await waitFor(() => expect(downloadTextFile).toHaveBeenCalled());
    expect(mockShowAlert).toHaveBeenLastCalledWith('Exported planned workouts.', {
      tone: 'success',
      replaceKey: 'workout-export',
    });
  });

  it('uses one replaceable success alert for workout moves', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 25));
    try {
      jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({
        data: [{ id: 'workout-1', date: '2026-09-25', status: 'scheduled', template: { name: 'Leg day' }, workout_exercises: [] }],
        error: null,
      });
      jest.mocked(moveWorkouts).mockResolvedValue({
        data: [{ id: 'workout-1', date: '2026-09-26' }],
        error: null,
      });
      render(<PastWorkouts />);

      fireEvent.click(screen.getByLabelText('More calendar actions'));
      fireEvent.click(screen.getByRole('button', { name: 'Select Workouts' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Select Leg day on 2026-09-25' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));
      fireEvent.change(screen.getByLabelText('New date for first workout'), { target: { value: '2026-09-26' } });
      await act(async () => {
        fireEvent.submit(screen.getByLabelText('New date for first workout').closest('form')!);
      });

      expect(moveWorkouts).toHaveBeenCalledWith([{ id: 'workout-1', date: '2026-09-26' }], 'user-1');
      expect(mockShowAlert).toHaveBeenCalledWith('Moved 1 workout.', { tone: 'success', replaceKey: 'workout-move' });
    } finally {
      jest.useRealTimers();
    }
  });
});
