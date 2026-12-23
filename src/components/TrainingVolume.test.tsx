import { fireEvent, render, screen } from '@testing-library/react';
import { TrainingVolume } from './TrainingVolume';

jest.mock('chart.js', () => ({
  CategoryScale: {}, Chart: { register: jest.fn() }, Filler: {}, Legend: {}, LinearScale: {},
  LineElement: {}, PointElement: {}, Title: {}, Tooltip: {},
}));
jest.mock('react-chartjs-2', () => ({
  Line: ({ data }: any) => <div data-testid="volume-chart" data-labels={JSON.stringify(data.labels)} data-values={JSON.stringify(data.datasets[0].data)} />,
}));
jest.mock('./ResponsiveSegmentedControl', () => ({
  ResponsiveSegmentedControl: ({ options, onChange }: any) => <div>{options.map((option: any) => <button key={option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>,
}));

const workout = (date: string, muscle: string, sets: number) => ({
  id: `${date}-${muscle}`, date,
  workout_exercises: [{ exercise: { exercise_type: 'strength', target_muscle: muscle }, sets, workout_sets: Array.from({ length: sets }, () => ({ completed: true })) }],
});

it('defaults to weekly sets and keeps daily and muscle filters available', () => {
  render(<TrainingVolume workouts={[workout('2026-08-01', 'Chest', 2), workout('2026-08-03', 'Back', 3)] as any} startOfWeek={1} theme="default" loading={false} />);
  const chart = screen.getByTestId('volume-chart');
  expect(chart).toHaveAttribute('data-values', '[2,3]');
  fireEvent.change(screen.getByLabelText('Muscle group'), { target: { value: 'Chest' } });
  expect(chart).toHaveAttribute('data-values', '[2,0]');
  fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
  expect(chart).toHaveAttribute('data-values', '[2,0]');
});
