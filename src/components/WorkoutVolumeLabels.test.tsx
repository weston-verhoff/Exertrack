import { act, render, screen, waitFor } from '@testing-library/react';
import { WorkoutExercise } from '../types/workout';
import { THEME_DEFINITIONS } from '../themes/definitions';
import { compileTheme } from '../themes/compiler';
import { contrastRatio } from '../utils/themeContrast';
import { WorkoutVolume } from './WorkoutVolume';

function exercise(muscle: string, count: number, index: number): WorkoutExercise {
  return {
    id: `entry-${index}`, exercise_id: `exercise-${index}`, order: index,
    exercise: { id: `exercise-${index}`, name: muscle, target_muscle: muscle, exercise_type: 'strength' },
    workout_sets: Array.from({ length: count }, (_, set_number) => ({ set_number: set_number + 1 })),
  };
}

const palettes = Object.fromEntries(THEME_DEFINITIONS.map(theme => [theme.id, compileTheme(theme).tokens]));
const originalResizeObserver = globalThis.ResizeObserver;
let resize: ResizeObserverCallback;
let segmentWidth = 120;

beforeEach(() => {
  segmentWidth = 120;
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe() {}
    disconnect() {}
    unobserve() {}
  } as typeof ResizeObserver;
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('workout-volume__segment') ? segmentWidth : 0;
  });
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: this.classList.contains('workout-volume__segment-label') ? (this.textContent?.length ?? 0) * 12 : 0 } as DOMRect;
  });
  const actualStyle = window.getComputedStyle.bind(window);
  jest.spyOn(window, 'getComputedStyle').mockImplementation(element => {
    if (!(element instanceof HTMLElement) || !element.classList.contains('workout-volume__segment')) return actualStyle(element);
    if (element.style.backgroundColor) return { backgroundColor: element.style.backgroundColor } as CSSStyleDeclaration;
    const theme = document.documentElement.dataset.theme ?? 'default';
    const color = palettes[theme][`--color-chart-series-${element.dataset.color}`];
    return { backgroundColor: color } as CSSStyleDeclaration;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.ResizeObserver = originalResizeObserver;
  delete document.documentElement.dataset.theme;
});

it.each(THEME_DEFINITIONS)('chooses the higher-contrast label color for all seven slots in $name', async theme => {
  document.documentElement.dataset.theme = theme.id;
  const { container } = render(<WorkoutVolume exercises={Array.from({ length: 7 }, (_, index) => exercise(`Group ${index}`, 1, index))} />);
  const segments = Array.from(container.querySelectorAll<HTMLElement>('.workout-volume__segment'));
  expect(segments).toHaveLength(7);
  segments.forEach((segment, index) => {
    const label = segment.querySelector<HTMLElement>('.workout-volume__segment-label')!;
    const background = palettes[theme.id][`--color-chart-series-${index + 1}`];
    const blackContrast = contrastRatio('#000000', background)!;
    const whiteContrast = contrastRatio('#FFFFFF', background)!;
    expect(label.dataset.visible).toBe('true');
    const textColor = label.style.color === 'black' ? '#000000' : '#FFFFFF';
    expect(contrastRatio(textColor, background)).toBeCloseTo(Math.max(blackContrast, whiteContrast), 5);
    expect(contrastRatio(textColor, background)).toBeGreaterThanOrEqual(4.5);
  });
  expect(screen.getByRole('img', { name: /Set distribution:/ })).toHaveAccessibleName(/Group 0 1/);
});

it('recalculates label colors when the theme changes', async () => {
  document.documentElement.dataset.theme = 'default';
  const { container } = render(<WorkoutVolume exercises={[exercise('Chest', 8, 0), exercise('Back', 2, 1)]} />);
  const label = container.querySelector<HTMLElement>('.workout-volume__segment-label')!;
  const first = label.style.color;
  document.documentElement.dataset.theme = 'dark';
  await waitFor(() => expect(label.style.color).not.toBe(first));
  const background = palettes.dark['--color-chart-series-1'];
  expect(contrastRatio(label.style.color === 'black' ? '#000000' : '#FFFFFF', background)).toBeGreaterThanOrEqual(4.5);
});

it('recalculates when a segment background changes', async () => {
  document.documentElement.dataset.theme = 'default';
  const { container } = render(<WorkoutVolume exercises={[exercise('Chest', 8, 0), exercise('Back', 2, 1)]} />);
  const segment = container.querySelector<HTMLElement>('.workout-volume__segment')!;
  const label = segment.querySelector<HTMLElement>('.workout-volume__segment-label')!;
  const first = label.style.color;
  segment.style.backgroundColor = 'rgb(255, 255, 255)';
  await waitFor(() => expect(label.style.color).not.toBe(first));
  expect(label.style.color).toBe('black');
});

it('hides narrow labels using measured text width and restores them on resize', () => {
  const { container, rerender } = render(<WorkoutVolume exercises={[exercise('Chest', 9, 0), exercise('Back', 1, 1)]} />);
  const label = container.querySelector<HTMLElement>('.workout-volume__segment-label')!;
  expect(label.dataset.visible).toBe('true');
  segmentWidth = 27; // One digit needs 12px of text plus 16px of horizontal space.
  act(() => resize([], {} as ResizeObserver));
  expect(label.dataset.visible).toBe('false');
  expect(screen.getByRole('img')).toHaveAccessibleName('Set distribution: Chest 9, Back 1');
  expect(container.querySelector('.workout-volume__count')).toHaveTextContent('9');
  segmentWidth = 36;
  act(() => resize([], {} as ResizeObserver));
  expect(label.dataset.visible).toBe('true');
  rerender(<WorkoutVolume exercises={[exercise('Chest', 10, 0), exercise('Back', 1, 1)]} />);
  expect(container.querySelector('.workout-volume__segment-label')).toHaveAttribute('data-visible', 'false');
});
