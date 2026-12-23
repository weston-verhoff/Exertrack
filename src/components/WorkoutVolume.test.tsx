import { render, screen, within } from '@testing-library/react';
import { WorkoutExercise } from '../types/workout';
import { WorkoutVolume } from './WorkoutVolume';

function exercise(muscle: string, sets: number, index: number): WorkoutExercise {
  return {
    id: `entry-${index}`, exercise_id: `exercise-${index}`, order: index,
    exercise: { id: `exercise-${index}`, name: `Exercise ${index}`, target_muscle: muscle, exercise_type: 'strength' },
    workout_sets: Array.from({ length: sets }, (_, set) => ({ set_number: set + 1 })),
  };
}

it('keeps all six groups separate and resolves tied set counts alphabetically', () => {
  const { container } = render(<WorkoutVolume exercises={['Z', 'B', 'A', 'E', 'D', 'C'].map((name, index) => exercise(name, 2, index))} />);
  expect(screen.getByText('6 exercises · 6 muscle groups')).toBeInTheDocument();
  expect(Array.from(container.querySelectorAll('.workout-volume__name'), node => node.textContent)).toEqual(['A', 'B', 'C', 'D', 'E', 'Z']);
  expect(screen.queryByText('Other')).not.toBeInTheDocument();
  expect(container.querySelectorAll('.workout-volume__segment')).toHaveLength(6);
});

it('groups the remainder after sorting and shares positions and colors across both charts', () => {
  const counts = [7, 6, 5, 4, 3, 2, 2, 2, 2];
  const { container } = render(<WorkoutVolume exercises={counts.map((count, index) => exercise(`Group ${index + 1}`, count, index))} />);
  expect(screen.getByText('9 exercises · 9 muscle groups')).toBeInTheDocument();
  expect(within(container.querySelector('.workout-volume__total') as HTMLElement).getByText('33')).toBeInTheDocument();
  const rows = Array.from(container.querySelectorAll('.workout-volume__row')) as HTMLElement[];
  expect(rows.map(row => row.querySelector('.workout-volume__name')?.textContent)).toEqual(['Group 1', 'Group 2', 'Group 3', 'Group 4', 'Group 5', 'Group 6', 'Other']);
  expect(rows[6].querySelector('.workout-volume__count')).toHaveTextContent('6');
  expect(rows[6].querySelector('.workout-volume__percent')).toHaveTextContent('18%');
  expect((rows[0].querySelector('.workout-volume__bar') as HTMLElement).style.width).toBe('100%');
  expect((rows[6].querySelector('.workout-volume__bar') as HTMLElement).style.width).toBe(`${6 / 7 * 100}%`);
  const segments = Array.from(container.querySelectorAll('.workout-volume__segment')) as HTMLElement[];
  expect(segments).toHaveLength(rows.length);
  rows.forEach((row, index) => {
    const bar = row.querySelector('.workout-volume__bar') as HTMLElement;
    expect(bar).toHaveAttribute('data-color', String(index + 1));
    expect(segments[index]).toHaveAttribute('data-color', String(index + 1));
  });
  expect(segments[6].style.width).toBe(`${6 / 33 * 100}%`);
});

it('scales bars against Other when its combined count is largest', () => {
  const { container } = render(<WorkoutVolume exercises={Array.from({ length: 13 }, (_, index) => exercise(`Group ${index + 1}`, index === 0 ? 6 : 1, index))} />);
  const rows = Array.from(container.querySelectorAll('.workout-volume__row')) as HTMLElement[];
  expect(rows[6]).toHaveTextContent('Other');
  expect((rows[6].querySelector('.workout-volume__bar') as HTMLElement).style.width).toBe('100%');
  expect((rows[0].querySelector('.workout-volume__bar') as HTMLElement).style.width).toBe(`${6 / 7 * 100}%`);
});

it('updates group membership from changed exercises without changing source data', () => {
  const original = Array.from({ length: 7 }, (_, index) => exercise(`Group ${index + 1}`, 1, index));
  const { rerender } = render(<WorkoutVolume exercises={original} />);
  expect(screen.getByText('Other')).toBeInTheDocument();
  rerender(<WorkoutVolume exercises={original.slice(0, 6)} />);
  expect(screen.queryByText('Other')).not.toBeInTheDocument();
  expect(screen.getByText('6 exercises · 6 muscle groups')).toBeInTheDocument();
  expect(original).toHaveLength(7);
});

it('hides empty and cardio-only volume and shows one group without charts', () => {
  const cardio = exercise('Legs', 3, 0);
  cardio.exercise!.exercise_type = 'cardio';
  const { container, rerender } = render(<WorkoutVolume exercises={[]} />);
  expect(container.querySelector('.workout-volume')).not.toBeInTheDocument();
  rerender(<WorkoutVolume exercises={[cardio]} />);
  expect(container.querySelector('.workout-volume')).not.toBeInTheDocument();
  rerender(<WorkoutVolume exercises={[cardio, exercise('Chest', 2, 1)]} />);
  expect(screen.getByText('2 exercises · 1 muscle group')).toBeInTheDocument();
  expect(screen.getByText('Total Sets').previousSibling).toHaveTextContent('2');
  expect(container.querySelector('.workout-volume__single')).toHaveTextContent('Chest');
  expect(container.querySelector('.workout-volume__single')).toHaveTextContent('2 sets');
  expect(container.querySelector('.workout-volume__single-indicator')).toBeInTheDocument();
  expect(container.querySelector('.workout-volume__distribution')).not.toBeInTheDocument();
  expect(container.querySelector('.workout-volume__breakdown')).not.toBeInTheDocument();
  rerender(<WorkoutVolume exercises={[cardio, exercise('Chest', 2, 1), exercise('Back', 3, 2)]} />);
  expect(container.querySelector('.workout-volume__single')).not.toBeInTheDocument();
  expect(container.querySelector('.workout-volume__distribution')).toBeInTheDocument();
  expect(container.querySelectorAll('.workout-volume__row')).toHaveLength(2);
});

it('shows an unassigned single group with zero sets and no invalid dimensions', () => {
  const unassigned = exercise('', 0, 0);
  const { container } = render(<WorkoutVolume exercises={[unassigned]} />);
  expect(screen.getByText('1 exercise · 1 muscle group')).toBeInTheDocument();
  expect(screen.getByText('Unassigned')).toBeInTheDocument();
  expect(container.querySelector('.workout-volume__single-count')).toHaveTextContent('0 sets');
  expect(container.querySelector('.workout-volume__distribution')).not.toBeInTheDocument();
});
