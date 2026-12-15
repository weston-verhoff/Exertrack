import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { WorkoutExportScope } from '../utils/workoutExport';
import { blockStatus, effectiveEnd, TrainingBlock } from '../utils/trainingBlocks';
import { getLocalDateKey } from '../utils/weightTracking';
import { Drawer } from './Drawer';
import { WorkoutButton } from './WorkoutButton';
import '../styles/workout-export-drawer.css';

type DrawerScope = Exclude<WorkoutExportScope, 'selected'>;

const OPTIONS: Array<{ value: DrawerScope; label: string }> = [
  { value: 'this-week', label: 'This week' },
  { value: '2-weeks', label: 'Last 2 weeks' },
  { value: 'all', label: 'All workouts' },
  { value: 'planned', label: 'Future workouts' },
  { value: 'past', label: 'Past workouts' },
  { value: 'custom-range', label: 'Custom date range' },
  { value: 'training-block', label: 'Training block' },
];

export function WorkoutExportDrawer({
  isOpen,
  onClose,
  onExport,
  blocks = [],
  blocksLoading = false,
  blocksError = '',
}: {
  isOpen: boolean;
  onClose: () => void;
  onExport: (scope: DrawerScope, range?: { startDate: string; endDate: string }, blockId?: string) => Promise<boolean>;
  blocks?: Array<Pick<TrainingBlock, 'id' | 'name' | 'start_date' | 'planned_end_date' | 'effective_end_date'>>;
  blocksLoading?: boolean;
  blocksError?: string;
}) {
  const [scope, setScope] = useState<DrawerScope | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [blockId, setBlockId] = useState('');
  const [exporting, setExporting] = useState(false);
  const today = getLocalDateKey();
  const activeBlock = blocks.find(block => blockStatus(block, today) === 'active');
  const orderedBlocks = [...blocks].sort((a, b) => Number(blockStatus(b, today) === 'active') - Number(blockStatus(a, today) === 'active'));

  useEffect(() => {
    if (scope === 'training-block' && !blockId && activeBlock) setBlockId(activeBlock.id);
  }, [scope, blockId, activeBlock]);

  useEffect(() => {
    if (!isOpen) {
      setScope(null);
      setStartDate('');
      setEndDate('');
      setBlockId('');
      setExporting(false);
    }
  }, [isOpen]);

  const rangeInvalid = scope === 'custom-range' && (!startDate || !endDate || startDate > endDate);
  const blockInvalid = scope === 'training-block' && (blocksLoading || Boolean(blocksError) || !blocks.some(block => block.id === blockId));
  const canExport = Boolean(scope) && !rangeInvalid && !blockInvalid && !exporting;

  const submit = async () => {
    if (!scope || !canExport) return;
    setExporting(true);
    const succeeded = await onExport(
      scope,
      scope === 'custom-range' ? { startDate, endDate } : undefined,
      scope === 'training-block' ? blockId : undefined
    );
    setExporting(false);
    if (succeeded) onClose();
  };

  return (
    <Drawer isOpen={isOpen} onClose={onClose} tone="selection" width={420}>
      <div className="workout-export-drawer">
        <header>
          <h2>Export workouts</h2>
          <p>Choose which workouts to include.</p>
        </header>
        <fieldset>
          <legend>Export range</legend>
          {OPTIONS.map(option => (
            <label className="workout-export-option" key={option.value}>
              <input
                checked={scope === option.value}
                disabled={exporting}
                name="workout-export-scope"
                onChange={() => setScope(option.value)}
                type="radio"
              />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>

        {scope === 'custom-range' && (
          <div className="workout-export-dates">
            <label>Start date<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
            <label>End date<input type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></label>
            {startDate && endDate && startDate > endDate && <p role="alert">Start date must be on or before end date.</p>}
          </div>
        )}

        {scope === 'training-block' && <div className="workout-export-block">
          <label>Training block<select value={blockId} disabled={blocksLoading || Boolean(blocksError) || exporting} onChange={event => setBlockId(event.target.value)}>
            <option value="">Choose a block</option>
            {orderedBlocks.map(block => <option key={block.id} value={block.id}>{block.name} ({block.start_date} – {effectiveEnd(block)})</option>)}
          </select></label>
          {blocksLoading && <p>Loading training blocks...</p>}
          {blocksError && <p role="alert">{blocksError}</p>}
          {!blocksLoading && !blocksError && blocks.length === 0 && <p>No training blocks available.</p>}
          <p>Exports completed and planned workouts from the selected block.</p>
        </div>}

        <div className="workout-export-actions">
          <WorkoutButton label="Cancel" variant="secondary" disabled={exporting} onClick={onClose} />
          <WorkoutButton label="Export" icon={<Download size={18} />} disabled={!canExport} loading={exporting} loadingLabel="Exporting..." onClick={() => void submit()} />
        </div>
      </div>
    </Drawer>
  );
}
