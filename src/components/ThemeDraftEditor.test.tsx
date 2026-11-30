import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeDraftEditor } from './ThemeDraftEditor';
import { THEME_DEFINITIONS } from '../themes/definitions';
import { compileTheme } from '../themes/compiler';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
});

test('mode segments preserve seeds and reflect the current draft', () => {
  const original = THEME_DEFINITIONS[0];
  const update = jest.fn();
  const reset = jest.fn();
  const { rerender } = render(<ThemeDraftEditor draft={original} compilation={compileTheme(original)} update={update} reset={reset} />);
  const group = within(screen.getByRole('group', { name: 'Color generation mode' }));
  expect(group.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(group.getByRole('button', { name: 'Dark' }));
  expect(update).toHaveBeenLastCalledWith({ ...original, mode: 'dark' });
  fireEvent.click(group.getByRole('button', { name: 'Mixed' }));
  expect(update).toHaveBeenLastCalledWith({ ...original, mode: 'mixed' });
  const mixed = { ...original, mode: 'mixed' as const };
  rerender(<ThemeDraftEditor draft={mixed} compilation={compileTheme(mixed)} update={update} reset={reset} />);
  expect(group.getByRole('button', { name: 'Mixed' })).toHaveAttribute('aria-pressed', 'true');
});

test('diagnostics show seed, final color and derived input without inventing a failed result', () => {
  const draft = THEME_DEFINITIONS[0];
  const compilation = compileTheme(draft);
  compilation.diagnostics = [
    { severity: 'warning', message: 'Muted text adjusted.', seed: 'onSurface', colorChange: { from: '#ffffff', input: '#aaaaaa', to: '#bbbbbb' } },
    { severity: 'error', message: 'No color meets contrast.', seed: 'primary', colorChange: { from: '#ffeeaa' } },
  ];
  render(<ThemeDraftEditor draft={draft} compilation={compilation} update={jest.fn()} reset={jest.fn()} />);
  const warning = screen.getByText('Muted text adjusted.', { exact: false }).closest('li')!;
  expect(warning).toHaveTextContent('Seed to adjust: onSurface');
  expect(warning).toHaveTextContent('Color change: #ffffff → #bbbbbb');
  expect(warning).toHaveTextContent('derived input: #aaaaaa');
  const failure = screen.getByText('No color meets contrast.', { exact: false }).closest('li')!;
  expect(failure).toHaveTextContent('Seed to adjust: primary');
  expect(failure).toHaveTextContent('Color change: #ffeeaa → No valid adjustment found.');
});


test('color swatches follow typed seeds and picking a color updates the seed', () => {
  const draft = THEME_DEFINITIONS[0];
  const update = jest.fn();
  const { rerender } = render(<ThemeDraftEditor draft={draft} compilation={compileTheme(draft)} update={update} reset={jest.fn()} />);
  const picker = screen.getByLabelText('Pick primary seed color');
  expect(picker).toHaveAttribute('type', 'color');
  expect(picker).toHaveValue(draft.seeds.primary.toLowerCase());
  fireEvent.change(picker, { target: { value: '#123456' } });
  expect(update).toHaveBeenLastCalledWith({ ...draft, seeds: { ...draft.seeds, primary: '#123456' } });
  const edited = { ...draft, seeds: { ...draft.seeds, primary: '#abcdef' } };
  rerender(<ThemeDraftEditor draft={edited} compilation={compileTheme(edited)} update={update} reset={jest.fn()} />);
  expect(picker).toHaveValue('#abcdef');
});

test('gradient swatches edit the first hex stop while preserving the gradient', () => {
  Object.defineProperty(globalThis.CSS, 'supports', { configurable: true, value: jest.fn(() => true) });
  const draft = { ...THEME_DEFINITIONS[0], mode: 'mixed' as const, gradients: { canvas: 'linear-gradient(to bottom, #123456, #abcdef)' } };
  const update = jest.fn();
  render(<ThemeDraftEditor draft={draft} compilation={compileTheme(draft)} update={update} reset={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Pick Canvas gradient color'), { target: { value: '#654321' } });
  expect(update).toHaveBeenLastCalledWith({ ...draft, gradients: { canvas: 'linear-gradient(to bottom, #654321, #abcdef)' } });
  expect(screen.getByLabelText('Pick on-canvas seed color')).toHaveAttribute('type', 'color');
  expect(screen.getByLabelText('Pick Surface background color')).toHaveAttribute('type', 'color');
});
