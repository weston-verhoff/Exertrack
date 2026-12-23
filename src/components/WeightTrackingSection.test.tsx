import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SystemAlertProvider } from '../context/SystemAlertContext';
import {
  createWeightEntry,
  deleteWeightEntry,
  fetchWeightEntries,
  updateWeightEntry,
} from '../services/weightService';
import { WeightTrackingSection } from './WeightTrackingSection';
import { addDays } from '../utils/trainingBlocks';
import { getLocalDateKey } from '../utils/weightTracking';

jest.mock('react-chartjs-2', () => ({
  Line: ({ data, options }: { data: any; options: any }) => {
    const firstX = data.datasets[0]?.data[0]?.x;
    return (
      <div
        data-testid="weight-chart"
        data-x-scale={options.scales.x.type}
        data-first-date={options.scales.x.ticks.callback(firstX)}
        data-tooltip-date={options.plugins.tooltip.callbacks.title([
          { parsed: { x: firstX } },
        ])}
      >
        {JSON.stringify(data)}
      </div>
    );
  },
}));

jest.mock('../services/weightService', () => ({
  createWeightEntry: jest.fn(),
  deleteWeightEntry: jest.fn(),
  fetchWeightEntries: jest.fn(),
  updateWeightEntry: jest.fn(),
}));

const entries = [
  {
    id: 'entry-1',
    user_id: 'user-1',
    weight_kg: 79.379,
    weighed_on: '2026-09-20',
    created_at: '2026-09-20T08:00:00Z',
  },
  {
    id: 'entry-2',
    user_id: 'user-1',
    weight_kg: 79,
    weighed_on: '2026-09-20',
    created_at: '2026-09-20T18:00:00Z',
  },
];

const renderSection = (weightSystem: 'imperial' | 'metric' = 'imperial') =>
  render(
    <SystemAlertProvider>
      <WeightTrackingSection
        userId="user-1"
        weightSystem={weightSystem}
        theme="default"
      />
    </SystemAlertProvider>
  );

describe('WeightTrackingSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchWeightEntries as jest.Mock).mockResolvedValue({
      data: entries,
      error: null,
    });
    (createWeightEntry as jest.Mock).mockResolvedValue({
      data: {
        id: 'entry-3',
        user_id: 'user-1',
        weight_kg: 81.647,
        weighed_on: '2026-09-24',
        created_at: '2026-09-24T12:00:00Z',
      },
      error: null,
    });
    (updateWeightEntry as jest.Mock).mockResolvedValue({
      data: { ...entries[1], weight_kg: 80 },
      error: null,
    });
    (deleteWeightEntry as jest.Mock).mockResolvedValue({
      data: null,
      error: null,
    });
  });

  it('shows all weight actions below a closed, expandable block plan', async () => {
    const today = getLocalDateKey();
    const end = addDays(today, 7);
    const block: any = {
      id: 'block-1', name: 'Bulk', start_date: today, planned_end_date: end, effective_end_date: null,
      starting_weight_kg: 79, weekly_rate_kg: 0.1,
      segments: [{ id: 'segment-1', block_id: 'block-1', anchor_date: today, end_date: end, anchor_weight_kg: 79, rate_kg_per_week: 0.1, created_at: today }],
    };
    const { container } = render(<SystemAlertProvider><WeightTrackingSection userId="user-1" weightSystem="imperial" theme="default" blocks={[block]} /></SystemAlertProvider>);
    await screen.findByTestId('weight-chart');

    const plan = container.querySelector('details.weight-tracking__plan-feedback') as HTMLDetailsElement;
    const actions = container.querySelector('.weight-tracking__actions')!;
    expect(plan).not.toHaveAttribute('open');
    expect(plan.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('More weight options')).not.toBeInTheDocument();
    expect(within(actions as HTMLElement).getAllByRole('button').map(button => button.textContent?.trim())).toEqual(['Add Weigh-in', 'Edit Weigh-ins', 'Export Weight Data']);
    fireEvent.click(screen.getByText('Bulk weight plan'));
    expect(plan).toHaveAttribute('open');
  });

  it('charts only the latest same-day entry in the preferred unit', async () => {
    renderSection();

    const chart = await screen.findByTestId('weight-chart');
    expect(within(screen.getByRole('group', { name: 'Body weight chart' })).getByLabelText('Current trend weight')).toBeInTheDocument();
    expect(screen.queryByText('Track body weight over time in your preferred unit.')).not.toBeInTheDocument();
    expect(chart).toHaveTextContent('Body Weight (lbs)');
    expect(chart).toHaveAttribute('data-x-scale', 'linear');
    expect(chart).toHaveAttribute('data-first-date', 'Sep 20, 2026');
    expect(chart).toHaveAttribute('data-tooltip-date', 'Sep 20, 2026');
    expect(chart).toHaveTextContent('174.2');
    expect(chart).not.toHaveTextContent('175');
    expect(chart).toHaveTextContent('14-day EMA');
  });

  it('adds a smooth time-aware EMA aligned with the weigh-in dates', async () => {
    (fetchWeightEntries as jest.Mock).mockResolvedValue({
      data: [
        { ...entries[0], id: 'trend-1', weighed_on: '2026-09-16', weight_kg: 81 },
        { ...entries[0], id: 'trend-2', weighed_on: '2026-09-17', weight_kg: 80.5 },
        { ...entries[0], id: 'trend-3', weighed_on: '2026-09-18', weight_kg: 80 },
        { ...entries[0], id: 'trend-4', weighed_on: '2026-09-19', weight_kg: 79.5 },
        { ...entries[0], id: 'trend-5', weighed_on: '2026-09-20', weight_kg: 79 },
      ],
      error: null,
    });

    renderSection('metric');

    const chart = await screen.findByTestId('weight-chart');
    const data = JSON.parse(chart.textContent ?? '{}');
    const trend = data.datasets[1];

    expect(trend.label).toBe('14-day EMA');
    expect(trend.data).toEqual([
      { x: 20712, y: 81 },
      { x: 20713, y: 80.976 },
      { x: 20714, y: 80.929 },
      { x: 20715, y: 80.86 },
      { x: 20716, y: 80.77 },
    ]);
    expect(trend).toEqual(expect.objectContaining({
      pointRadius: 0,
      pointHoverRadius: 0,
      cubicInterpolationMode: 'monotone',
      tension: 0.35,
      order: 1,
    }));
    expect(data.datasets[0].order).toBe(2);
    expect(trend).not.toHaveProperty('borderDash');
  });

  it('spaces chart points by the number of elapsed calendar days', async () => {
    (fetchWeightEntries as jest.Mock).mockResolvedValue({
      data: [
        { ...entries[0], id: 'dated-1', weighed_on: '2026-09-24' },
        { ...entries[0], id: 'dated-2', weighed_on: '2026-09-25' },
        { ...entries[0], id: 'dated-3', weighed_on: '2026-09-28' },
      ],
      error: null,
    });

    renderSection('metric');

    const chart = await screen.findByTestId('weight-chart');
    const data = JSON.parse(chart.textContent ?? '{}');
    const points = data.datasets[0].data;

    expect(points.map((point: { x: number }) => point.x)).toEqual([
      20720, 20721, 20724,
    ]);
    expect(points[1].x - points[0].x).toBe(1);
    expect(points[2].x - points[1].x).toBe(3);
  });

  it('keeps every same-day entry in history and displays one decimal place', async () => {
    renderSection();
    await screen.findByTestId('weight-chart');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Weigh-ins' }));

    const drawer = document.querySelector('.drawer-panel') as HTMLElement;
    const entryButtons = within(drawer).getAllByRole('button', {
      name: /Sep 20, 2026/,
    });
    expect(entryButtons).toHaveLength(2);
    expect(entryButtons[0]).toHaveTextContent('174.2 lbs');
    expect(entryButtons[1]).toHaveTextContent('175.0 lbs');
  });

  it('adds a dated weigh-in using canonical kilograms', async () => {
    renderSection();
    await screen.findByTestId('weight-chart');
    fireEvent.click(screen.getByRole('button', { name: 'Add Weigh-in' }));

    const drawer = document.querySelector('.drawer-panel') as HTMLElement;
    fireEvent.change(within(drawer).getByLabelText('Weight'), {
      target: { value: '180' },
    });
    fireEvent.change(within(drawer).getByLabelText('Date'), {
      target: { value: '2026-09-24' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(createWeightEntry).toHaveBeenCalledWith({
        userId: 'user-1',
        weightKg: 81.647,
        weighedOn: '2026-09-24',
      })
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Weigh-in added.');
  });

  it('edits without changing creation order and deletes after confirmation', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    renderSection('metric');
    await screen.findByTestId('weight-chart');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Weigh-ins' }));

    const drawer = document.querySelector('.drawer-panel') as HTMLElement;
    const entryButtons = within(drawer).getAllByRole('button', {
      name: /Sep 20, 2026/,
    });
    fireEvent.click(entryButtons[0]);
    fireEvent.change(within(drawer).getByLabelText('Weight'), {
      target: { value: '80' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(updateWeightEntry).toHaveBeenCalledWith({
        id: 'entry-2',
        userId: 'user-1',
        weightKg: 80,
        weighedOn: '2026-09-20',
      })
    );
    expect(updateWeightEntry).not.toHaveBeenCalledWith(
      expect.objectContaining({ created_at: expect.anything() })
    );

    await within(drawer).findByRole('heading', { name: 'Edit weigh-ins' });
    fireEvent.click(
      within(drawer).getAllByRole('button', { name: /Sep 20, 2026/ })[0]
    );
    fireEvent.click(within(drawer).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteWeightEntry).toHaveBeenCalledWith({
        id: 'entry-2',
        userId: 'user-1',
      })
    );
    expect(confirm).toHaveBeenCalledWith('Delete this weigh-in permanently?');
    confirm.mockRestore();
  });

  it('rejects future dates before calling the service', async () => {
    renderSection();
    await screen.findByTestId('weight-chart');
    fireEvent.click(screen.getByRole('button', { name: 'Add Weigh-in' }));
    const drawer = document.querySelector('.drawer-panel') as HTMLElement;
    fireEvent.change(within(drawer).getByLabelText('Weight'), {
      target: { value: '180' },
    });
    fireEvent.change(within(drawer).getByLabelText('Date'), {
      target: { value: '2999-01-01' },
    });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose today or an earlier date.'
    );
    expect(createWeightEntry).not.toHaveBeenCalled();
  });
});
