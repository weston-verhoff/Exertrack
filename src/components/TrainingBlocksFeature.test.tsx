import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrainingBlocksFeature } from './TrainingBlocksFeature';
import { TrainingBlock, addDays } from '../utils/trainingBlocks';
import { getLocalDateKey } from '../utils/weightTracking';
import { saveTrainingBlock } from '../services/trainingBlockService';
import { fetchWorkoutExportData } from '../services/workoutExportService';
import { downloadTextFile } from '../utils/workoutExport';

jest.mock('../hooks/useTemplates', () => ({ useTemplates: () => ({ templates: [], groups: [] }) }));
jest.mock('../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
jest.mock('../services/weightService', () => ({ fetchWeightEntries: () => Promise.resolve({ data: [], error: null }) }));
jest.mock('../services/trainingBlockService', () => ({ saveTrainingBlock: jest.fn(), finalizeBlockAnchor: jest.fn() }));
jest.mock('../services/workoutExportService', () => ({ fetchWorkoutExportData: jest.fn() }));
jest.mock('../utils/workoutExport', () => ({ ...jest.requireActual('../utils/workoutExport'), downloadTextFile: jest.fn() }));

const today = getLocalDateKey();
const block = (start: string, end: string): TrainingBlock => ({
  id: 'block-1', user_id: 'user-1', name: 'Base Phase', phase: 'maintenance', start_date: start, planned_end_date: end,
  effective_end_date: null, template_snapshots: [], priority_muscles: [], planning_notes: '', retrospective_notes: '',
  weekly_rate_kg: null, starting_weight_kg: null, anchor_source: null, created_at: '', updated_at: '', segments: [],
});

test('shows the empty state and creates a block without optional objectives', async () => {
  jest.mocked(saveTrainingBlock).mockResolvedValue({ data: 'new-block', error: null });
  const onRefresh = jest.fn().mockResolvedValue(undefined);
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[]} onRefresh={onRefresh} entry />); });
  fireEvent.click(screen.getByRole('button', { name: 'Start New Block' }));
  fireEvent.change(screen.getByLabelText('Block name'), { target: { value: 'Winter Base' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create Block' }));
  await waitFor(() => expect(saveTrainingBlock).toHaveBeenCalledWith(null, expect.objectContaining({ name: 'Winter Base', weekly_rate_kg: 0, starting_weight_kg: null, template_snapshots: [], priority_muscles: [] })));
  expect(onRefresh).toHaveBeenCalled();
});

test('stays on the final step until Create Block is selected', async () => {
  jest.mocked(saveTrainingBlock).mockClear();
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  userEvent.click(screen.getByRole('button', { name: 'Start New Block' }));
  userEvent.type(screen.getByLabelText('Block name'), 'Winter Base');
  userEvent.click(screen.getByRole('button', { name: 'Next' }));
  userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText(/Step 3 of 3/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create Block' })).toBeInTheDocument();
  expect(saveTrainingBlock).not.toHaveBeenCalled();
});

test('weekly change accepts two decimals while starting weight accepts one', async () => {
  jest.mocked(saveTrainingBlock).mockResolvedValue({ data: 'new-block', error: null });
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  fireEvent.click(screen.getByRole('button', { name: 'Start New Block' }));
  fireEvent.change(screen.getByLabelText('Block name'), { target: { value: 'Winter Base' } });
  fireEvent.change(screen.getByLabelText('Phase type'), { target: { value: 'fat_loss' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  const rate = screen.getByLabelText('Desired weekly change (lbs/week)');
  const weight = screen.getByLabelText('Starting weight (lbs)');
  expect(rate).toHaveAttribute('type', 'number');
  expect(rate).toHaveAttribute('step', '0.01');
  expect(weight).toHaveAttribute('type', 'number');
  expect(weight).toHaveAttribute('step', '0.1');
  expect(weight).toHaveAttribute('placeholder', 'Recent average unavailable');
  fireEvent.change(rate, { target: { value: '0.25' } });
  fireEvent.change(weight, { target: { value: '180.5' } });
  fireEvent.change(rate, { target: { value: '0.255' } });
  fireEvent.change(weight, { target: { value: '180.55' } });
  expect(rate).toHaveValue(0.25);
  expect(weight).toHaveValue(180.5);
  fireEvent.click(screen.getByRole('button', { name: 'Create Block' }));
  await waitFor(() => expect(saveTrainingBlock).toHaveBeenCalledWith(null, expect.objectContaining({ weekly_rate_kg: -0.113, starting_weight_kg: 81.873 })));
});

test('early form submission advances the flow without saving', async () => {
  jest.mocked(saveTrainingBlock).mockClear();
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  fireEvent.click(screen.getByRole('button', { name: 'Start New Block' }));
  fireEvent.change(screen.getByLabelText('Block name'), { target: { value: 'Winter Base' } });
  const form = screen.getByRole('dialog').querySelector('form')!;
  fireEvent.submit(form);
  expect(screen.getByText(/Step 2 of 3/)).toBeInTheDocument();
  fireEvent.submit(form);
  expect(screen.getByText(/Step 3 of 3/)).toBeInTheDocument();
  expect(saveTrainingBlock).not.toHaveBeenCalled();
});

test('shows an active card and its time progress', async () => {
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[block(addDays(today, -7), addDays(today, 48))]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  expect(screen.getByText('Base Phase')).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Block time elapsed' })).toHaveAttribute('aria-valuenow', '14');
  expect(screen.getByRole('button', { name: 'Plan a New Block' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit Block' })).toHaveClass('workout-button--primary');
  expect(screen.getByText('Block metrics').closest('details')).not.toHaveAttribute('open');
});

test('previews an upcoming block and keeps history accessible', async () => {
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[block(addDays(today, 2), addDays(today, 57))]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  expect(screen.getByRole('button', { name: /Upcoming: Base Phase starts/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View All Blocks' }));
  expect(screen.getByRole('heading', { name: 'All Training Blocks' })).toBeInTheDocument();
});

test('exports completed and planned workouts inside the selected block through the workout export format', async () => {
  const start = addDays(today, -7);
  const end = addDays(today, 2);
  const workout = (id: string, date: string, status: string, exerciseName: string) => ({
    id, date, status, notes: null, workout_exercises: [{ id: `${id}-exercise`, exercise_id: id, order: 0, exercise: { id, name: exerciseName, target_muscle: 'biceps', exercise_type: 'strength' }, workout_sets: [] }],
  });
  jest.mocked(fetchWorkoutExportData).mockResolvedValue({ data: [
    workout('inside', start, 'completed', 'Included Curl'),
    workout('outside', addDays(start, -1), 'completed', 'Outside Curl'),
    workout('planned', end, 'scheduled', 'Planned Curl'),
  ] as any, error: null });
  jest.mocked(downloadTextFile).mockClear();
  await act(async () => { render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[block(start, end)]} onRefresh={jest.fn().mockResolvedValue(undefined)} entry />); });
  fireEvent.click(screen.getByRole('button', { name: 'View All Blocks' }));
  fireEvent.click(screen.getByRole('button', { name: /Base Phase/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Export Training Data' }));
  await waitFor(() => expect(downloadTextFile).toHaveBeenCalledTimes(1));
  const exported = jest.mocked(downloadTextFile).mock.calls[0][0];
  expect(exported.filename).toBe(`iwynfitness-block-base-phase-${start}-to-${end}.txt`);
  expect(exported.content).toContain('Included Curl');
  expect(exported.content).not.toContain('Outside Curl');
  expect(exported.content).toContain('Planned Curl');
});

test('lays out muscle group counts as separate wrapping items', async () => {
  const workouts: any[] = [{ id: 'workout', date: today, status: 'completed', workout_exercises: [
    { sets: 1, reps: null, weight: null, exercise: { name: 'Pull-up', target_muscle: 'Latissimus Dorsi', exercise_type: 'strength' }, workout_sets: [{ set_number: 1, completed: true }] },
    { sets: 1, reps: null, weight: null, exercise: { name: 'Curl', target_muscle: 'Biceps', exercise_type: 'strength' }, workout_sets: [{ set_number: 1, completed: true }] },
  ] }];
  let view: ReturnType<typeof render>;
  await act(async () => { view = render(<TrainingBlocksFeature userId="user-1" weightSystem="imperial" blocks={[block(addDays(today, -7), addDays(today, 48))]} onRefresh={jest.fn().mockResolvedValue(undefined)} workouts={workouts} entry />); });
  const metric = view!.container.querySelector('dd.training-block__muscle-sets');
  expect(metric).toHaveClass('training-block__metrics-wide');
  expect(metric?.querySelectorAll('span')).toHaveLength(2);
  expect(metric).toHaveTextContent('Latissimus Dorsi: 1');
});
