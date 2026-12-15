import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkoutExportDrawer } from './WorkoutExportDrawer';
import { addDays } from '../utils/trainingBlocks';
import { getLocalDateKey } from '../utils/weightTracking';

describe('WorkoutExportDrawer', () => {
  it('validates and submits an inclusive custom date range', async () => {
    const onExport = jest.fn().mockResolvedValue(true);
    render(<WorkoutExportDrawer isOpen onClose={jest.fn()} onExport={onExport} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Custom date range' }));
    const exportButton = screen.getByRole('button', { name: 'Export' });
    expect(exportButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-20' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-25' } });
    fireEvent.click(exportButton);

    await waitFor(() => expect(onExport).toHaveBeenCalledWith('custom-range', {
      startDate: '2026-09-20',
      endDate: '2026-09-25',
    }, undefined));
  });

  it('requires a block selection for a training block export', async () => {
    const onExport = jest.fn().mockResolvedValue(true);
    render(<WorkoutExportDrawer isOpen onClose={jest.fn()} onExport={onExport} blocks={[{
      id: 'block-1', name: 'Base Phase', start_date: '2026-09-01', planned_end_date: '2026-10-31', effective_end_date: '2026-10-15',
    }]} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Training block' }));
    const exportButton = screen.getByRole('button', { name: 'Export' });
    expect(exportButton).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Training block' }), { target: { value: 'block-1' } });
    expect(screen.getByRole('option', { name: 'Base Phase (2026-09-01 – 2026-10-15)' })).toBeInTheDocument();
    fireEvent.click(exportButton);

    await waitFor(() => expect(onExport).toHaveBeenCalledWith('training-block', undefined, 'block-1'));
  });

  it('selects an active training block when blocks finish loading', async () => {
    const today = getLocalDateKey();
    const activeBlock = { id: 'active', name: 'Current Phase', start_date: addDays(today, -2), planned_end_date: addDays(today, 2), effective_end_date: null };
    const oldBlock = { id: 'old', name: 'Old Phase', start_date: addDays(today, -20), planned_end_date: addDays(today, -10), effective_end_date: null };
    const onExport = jest.fn().mockResolvedValue(true);
    const onClose = jest.fn();
    const { rerender } = render(<WorkoutExportDrawer isOpen onClose={onClose} onExport={onExport} blocks={[]} blocksLoading />);

    fireEvent.click(screen.getByRole('radio', { name: 'Training block' }));
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    rerender(<WorkoutExportDrawer isOpen onClose={onClose} onExport={onExport} blocks={[oldBlock, activeBlock]} />);

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Training block' })).toHaveValue('active'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(onExport).toHaveBeenCalledWith('training-block', undefined, 'active'));
  });
});
