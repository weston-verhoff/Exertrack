import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkoutCalendar } from './WorkoutCalendar';
import { fetchWorkoutsInDateRange, WorkoutWithTemplate } from '../services/workoutService';

let mockOnDragEnd: ((event: any) => void) | null = null;

jest.mock('@dnd-kit/core', () => ({
  DndContext: ({ children, onDragEnd }: any) => {
    mockOnDragEnd = onDragEnd;
    return <>{children}</>;
  },
  PointerSensor: function PointerSensor() {},
  KeyboardSensor: function KeyboardSensor() {},
  pointerWithin: jest.fn(),
  rectIntersection: jest.fn(),
  useSensor: () => ({}),
  useSensors: () => [],
  useDraggable: () => ({ attributes: {}, listeners: {}, setNodeRef: jest.fn(), transform: null, isDragging: false }),
  useDroppable: () => ({ setNodeRef: jest.fn(), isOver: false }),
}));

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ userId: 'user-1' }) }));
jest.mock('../services/workoutService', () => ({ fetchWorkoutsInDateRange: jest.fn() }));
jest.mock('../services/trainingBlockService', () => ({ fetchTrainingBlocks: () => Promise.resolve({ data: [], error: null }) }));
jest.mock('./WorkoutDetailsDrawer', () => ({ WorkoutDetailsDrawer: () => null }));

const workouts: WorkoutWithTemplate[] = [
  { id: 'first', date: '2026-09-25', status: 'scheduled', template: { name: 'Leg day' }, workout_exercises: [] },
  { id: 'second', date: '2026-09-28', status: 'scheduled', template: { name: 'Upper body' }, workout_exercises: [] },
];

describe('WorkoutCalendar individual drag move', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 25));
    jest.mocked(fetchWorkoutsInDateRange).mockResolvedValue({ data: workouts, error: null });
  });

  afterEach(() => jest.useRealTimers());

  it('moves only the dragged workout and preserves the bulk selection', async () => {
    const onMoveSelected = jest.fn(async (updates: Array<{ id: string; date: string }>) => updates);
    render(
      <WorkoutCalendar
        initialWorkouts={workouts}
        onDelete={jest.fn()}
        onStatusChange={jest.fn()}
        onWorkoutUpdated={jest.fn()}
        onExportSelected={jest.fn().mockResolvedValue(undefined)}
        onDeleteSelected={jest.fn().mockResolvedValue([])}
        onMoveSelected={onMoveSelected}
      />
    );

    expect(screen.queryByRole('button', { name: 'Drag Leg day to another day' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('More calendar actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Select Workouts' }));
    expect(screen.getAllByRole('button', { name: 'Drag Leg day to another day' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Drag Upper body to another day' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select Leg day on 2026-09-25' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Upper body on 2026-09-28' }));

    await act(async () => {
      mockOnDragEnd?.({ active: { data: { current: { workoutId: 'first' } } }, over: null });
    });
    expect(onMoveSelected).not.toHaveBeenCalled();

    await act(async () => {
      mockOnDragEnd?.({
        active: { data: { current: { workoutId: 'first' } } },
        over: { data: { current: { dateKey: '2026-09-27' } } },
      });
    });

    expect(onMoveSelected).toHaveBeenCalledWith([{ id: 'first', date: '2026-09-27' }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deselect Leg day on 2026-09-27' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Deselect Upper body on 2026-09-28' })).toBeInTheDocument();
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.getByLabelText('New date for first workout')).toHaveValue('2026-09-27');
  });
});
