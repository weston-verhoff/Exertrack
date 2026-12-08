import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { WorkoutNotesEditor } from './WorkoutNotesEditor';
import { parseWorkoutNotes } from '../utils/workoutNotes';

function EditorHarness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <>
    <WorkoutNotesEditor value={value} onChange={setValue} />
    <output data-testid="stored-note">{value}</output>
  </>;
}

test('loads a legacy note and saves a bulleted list with the toolbar', () => {
  render(<EditorHarness initial="Bench" />);
  const editor = screen.getByRole('textbox', { name: 'Notes about this workout' });
  expect(editor).toHaveTextContent('Bench');

  fireEvent.click(screen.getByRole('button', { name: 'Bulleted list' }));
  expect(screen.getByRole('button', { name: 'Bulleted list' })).toHaveAttribute('aria-pressed', 'true');

  const stored = screen.getByTestId('stored-note').textContent ?? '';
  expect(stored).toMatch(/^iwyn-richtext-v1:/);
  const document = parseWorkoutNotes(stored);
  expect(document.content?.[0]?.type).toBe('bulletList');
  expect(document.content?.[0]?.content?.[0]?.content?.[0]?.content?.[0]?.text).toBe('Bench');
});

test('offers only the four requested formatting controls', () => {
  render(<EditorHarness />);
  const toolbar = screen.getByRole('toolbar', { name: 'Workout note formatting' });
  expect(toolbar.querySelectorAll('button')).toHaveLength(4);
  expect(screen.getByRole('button', { name: 'Underline' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bulleted list' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Numbered list' })).toBeInTheDocument();
});

