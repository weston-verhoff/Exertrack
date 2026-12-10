import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkoutCalendar, getCalendarDays, getMovedWorkoutDates } from './WorkoutCalendar';
import { fetchWorkoutsInDateRange } from '../services/workoutService';
import { WorkoutWithTemplate } from '../services/workoutService';

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userId: 'user-1' }),
}));

jest.mock('../services/workoutService', () => ({
  fetchWorkoutsInDateRange: jest.fn(),
}));

jest.mock('./WorkoutDetailsDrawer', () => ({
  WorkoutDetailsDrawer: ({ workout, onClose }: any) => (
    <div>
      <p>Drawer for {workout.id}</p>
      <button type="button" onClick={onClose}>Close drawer</button>
    </div>
  ),
}));

const workout: WorkoutWithTemplate = {
  id: 'workout-1',
  date: '2026-09-25',
  status: 'scheduled',
  template: { name: 'Leg day' },
  workout_exercises: [],
};

describe('WorkoutCalendar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({
      data: [workout],
      error: null,
    });
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 25));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds complete Sunday-to-Saturday calendar weeks', () => {
    const days = getCalendarDays(new Date(2026, 8, 1));
    expect(days).toHaveLength(35);
    expect(days[0].getDay()).toBe(0);
    expect(days[days.length - 1].getDay()).toBe(6);
  });

  it('loads the visible month and opens the workout drawer from View', async () => {
    render(
      <WorkoutCalendar
        initialWorkouts={[workout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    expect(screen.getByRole('heading', { name: 'September 2026' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Leg day on 2026-09-25' }));
    expect(screen.getByText('Drawer for workout-1')).toBeInTheDocument();

    await waitFor(() => expect(fetchWorkoutsInDateRange).toHaveBeenCalledWith({
      userId: 'user-1',
      startDate: '2026-08-30',
      endDate: '2026-10-03',
    }));
  });

  it('moves to the next month', async () => {
    render(
      <WorkoutCalendar
        initialWorkouts={[]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
    await waitFor(() => expect(fetchWorkoutsInDateRange).toHaveBeenLastCalledWith({
      userId: 'user-1',
      startDate: '2026-09-27',
      endDate: '2026-10-31',
    }));
  });

  it('keeps adjacent-month workouts visible and opens their month when selected', async () => {
    const previousMonthWorkout: WorkoutWithTemplate = {
      ...workout,
      id: 'workout-previous-month',
      date: '2026-08-31',
      status: 'completed',
      template: { name: 'August workout' },
    };
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({
      data: [workout, previousMonthWorkout],
      error: null,
    });

    render(
      <WorkoutCalendar
        initialWorkouts={[workout, previousMonthWorkout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'View August workout on 2026-08-31' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Show workouts for 2026-08-31' }));

    expect(screen.getByRole('heading', { name: 'August 2026' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Monday, August 31' })).toBeInTheDocument();
    await waitFor(() => expect(fetchWorkoutsInDateRange).toHaveBeenLastCalledWith({
      userId: 'user-1',
      startDate: '2026-07-26',
      endDate: '2026-09-05',
    }));
  });

  it('shows no more than three exercise names in a workout block', async () => {
    const workoutWithExercises: WorkoutWithTemplate = {
      ...workout,
      workout_exercises: ['Squat', 'Deadlift', 'Leg Curl', 'Calf Raise'].map((name, index) => ({
        id: `workout-exercise-${index}`,
        exercise_id: `exercise-${index}`,
        order: index,
        exercise: {
          id: `exercise-${index}`,
          name,
          target_muscle: 'Legs',
          exercise_type: 'strength' as const,
        },
        workout_sets: [],
      })),
    };
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({
      data: [workoutWithExercises],
      error: null,
    });

    render(
      <WorkoutCalendar
        initialWorkouts={[workoutWithExercises]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    expect(screen.getAllByText('Squat').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Deadlift').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leg Curl').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Calf Raise')).toHaveLength(0);
    await waitFor(() => expect(document.querySelector('.workout-calendar__message[role="status"]')).not.toBeInTheDocument());
  });

  it('selects a day and opens its workout from the mobile agenda', async () => {
    const { container } = render(
      <WorkoutCalendar
        initialWorkouts={[workout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show workouts for 2026-09-24' }));
    expect(screen.getByRole('heading', { name: 'Thursday, September 24' })).toBeInTheDocument();
    expect(screen.getByText('No workouts scheduled.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show workouts for 2026-09-25' }));
    const agenda = container.querySelector('.workout-calendar__agenda');
    expect(agenda).not.toBeNull();
    fireEvent.click(within(agenda as HTMLElement).getByRole('button', { name: 'View' }));
    expect(screen.getByText('Drawer for workout-1')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.workout-calendar__message[role="status"]')).not.toBeInTheDocument());
  });

  it('exports explicitly selected workouts', async () => {
    const onExportSelected = jest.fn().mockResolvedValue(undefined);
    const { container } = render(
      <WorkoutCalendar
        initialWorkouts={[workout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={onExportSelected}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={jest.fn().mockResolvedValue([])}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    const selectableWorkout = screen.getByRole('button', { name: 'Select Leg day on 2026-09-25' });
    expect(selectableWorkout).toHaveClass('workout-calendar__event--selectable');
    fireEvent.click(selectableWorkout);
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(container.querySelector('.workout-calendar__selection-mark svg')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    });

    await waitFor(() => expect(onExportSelected).toHaveBeenCalledWith(['workout-1']));
    expect(screen.getByRole('button', { name: 'Export' })).not.toBeDisabled();
  });

  it('keeps calendar day gaps when moving workouts across months and a daylight saving change', () => {
    expect(getMovedWorkoutDates([
      { id: 'later', date: '2026-10-31' },
      { id: 'first', date: '2026-10-29' },
    ], '2026-11-01')).toEqual([
      { id: 'later', date: '2026-11-03' },
      { id: 'first', date: '2026-11-01' },
    ]);
  });

  it('moves the earliest selected workout to the entered date and refreshes the calendar', async () => {
    const laterWorkout = { ...workout, id: 'workout-2', date: '2026-09-28', template: { name: 'Upper body' } };
    const onMoveSelected = jest.fn(async (updates: Array<{ id: string; date: string }>) => updates);
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({ data: [workout, laterWorkout], error: null });
    render(
      <WorkoutCalendar
        initialWorkouts={[workout, laterWorkout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={onMoveSelected}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Upper body on 2026-09-28' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Leg day on 2026-09-25' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.getByLabelText('New date for first workout')).toHaveValue('2026-09-25');
    fireEvent.change(screen.getByLabelText('New date for first workout'), { target: { value: '2026-10-30' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move workouts' }));
    });

    expect(onMoveSelected).toHaveBeenCalledWith([
      { id: 'workout-2', date: '2026-11-02' },
      { id: 'workout-1', date: '2026-10-30' },
    ]);
    expect(screen.getByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select' })).toBeInTheDocument();
  });

  it('shows a selected workout moved in from a different month', async () => {
    const octoberWorkout = { ...workout, id: 'workout-october', date: '2026-10-04', template: { name: 'October workout' } };
    jest.mocked(fetchWorkoutsInDateRange).mockImplementation(async ({ startDate }) => ({
      data: startDate === '2026-08-30' ? [workout] : [octoberWorkout],
      error: null,
    }));
    const onMoveSelected = jest.fn(async (updates: Array<{ id: string; date: string }>) => updates);
    render(
      <WorkoutCalendar
        initialWorkouts={[workout]}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={onMoveSelected}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Leg day on 2026-09-25' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select October workout on 2026-10-04' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Select October workout on 2026-10-04' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    fireEvent.change(screen.getByLabelText('New date for first workout'), { target: { value: '2026-10-15' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move workouts' }));
    });

    expect(onMoveSelected).toHaveBeenCalledWith([
      { id: 'workout-1', date: '2026-10-15' },
      { id: 'workout-october', date: '2026-10-24' },
    ]);
    expect(screen.getByRole('button', { name: 'View Leg day on 2026-10-15' })).toBeInTheDocument();
  });
});
