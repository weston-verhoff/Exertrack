import { themeChartPlugin } from '../utils/themeChartPlugin';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Download } from 'lucide-react';
import { Drawer } from './Drawer';
import { WorkoutButton } from './WorkoutButton';
import { ChartSkeleton } from './LoadingSkeletons';
import { useSystemAlerts } from '../context/SystemAlertContext';
import { WeightSystem } from '../services/accountService';
import {
  createWeightEntry,
  deleteWeightEntry,
  fetchWeightEntries,
  updateWeightEntry,
  WeightEntry,
} from '../services/weightService';
import {
  formatWeightDisplay,
  formatWeightEntriesAsCsv,
  formatWeightValue,
  getLocalDateKey,
  getWeightUnit,
  toStoredKilograms,
  downloadCsvFile,
} from '../utils/weightTracking';
import { getTimeAwareEma } from '../utils/chartAnalytics';
import { blockStatus, daysBetween, emaAt, effectiveEnd, plannedWeightAt, trajectoryPoints, TrainingBlock } from '../utils/trainingBlocks';

type DrawerMode = 'closed' | 'add' | 'history' | 'edit';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const chartDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const dateKeyToChartDay = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY;
};

const formatChartDay = (value: number) =>
  chartDateFormatter.format(new Date(value * MILLISECONDS_PER_DAY));

const timelineSort = (a: WeightEntry, b: WeightEntry) =>
  a.weighed_on.localeCompare(b.weighed_on) ||
  a.created_at.localeCompare(b.created_at) ||
  a.id.localeCompare(b.id);

const historySort = (a: WeightEntry, b: WeightEntry) => -timelineSort(a, b);

function WeightNumberInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      aria-label="Weight"
      className="workout-details__numeric-input metric-field__control"
      type="text"
      inputMode="decimal"
      value={value}
      onChange={(event) => {
        const next = event.target.value;
        if (next === '' || /^\d*(?:\.\d*)?$/.test(next)) onChange(next);
      }}
      onBlur={() => {
        const number = Number(value);
        if (value && Number.isFinite(number)) onChange(String(number));
      }}
    />
  );
}

export function WeightTrackingSection({
  userId,
  weightSystem,
  theme,
  blocks = [],
}: {
  userId: string;
  weightSystem: WeightSystem;
  theme: string;
  blocks?: TrainingBlock[];
}) {
  const [entries, setEntries] = useState<WeightEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>('closed');
  const [editingEntry, setEditingEntry] = useState<WeightEntry | null>(null);
  const [weightValue, setWeightValue] = useState('');
  const [weighedOn, setWeighedOn] = useState(getLocalDateKey());
  const [saving, setSaving] = useState(false);
  const { showAlert } = useSystemAlerts();
  const unit = getWeightUnit(weightSystem);
  const today = getLocalDateKey();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchWeightEntries({ userId }).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setLoadError(error);
        showAlert(error, { tone: 'error' });
      }
      setEntries((data ?? []).slice().sort(timelineSort));
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [showAlert, userId]);

  const chartEntries = useMemo(() => {
    const latestByDate = new Map<string, WeightEntry>();

    entries.forEach((entry) => {
      const current = latestByDate.get(entry.weighed_on);
      if (!current || timelineSort(current, entry) < 0) {
        latestByDate.set(entry.weighed_on, entry);
      }
    });

    return Array.from(latestByDate.values()).sort(timelineSort);
  }, [entries]);

  const chartData = useMemo(() => {
    void theme;
    const styles = getComputedStyle(document.documentElement);
    const lineColor =
      styles.getPropertyValue('--color-chart-series-2').trim() ||
      styles.getPropertyValue('--color-chart-series-1').trim();
    const fillColor =
      styles.getPropertyValue('--color-chart-series-2-fill').trim() ||
      styles.getPropertyValue('--color-chart-series-1-fill').trim();
    const trendColor =
      styles.getPropertyValue('--color-chart-series-3').trim() || lineColor;
    const planColor = styles.getPropertyValue('--color-chart-series-1').trim() || trendColor;
    const weights = chartEntries.map((entry) =>
      formatWeightValue(entry.weight_kg, weightSystem)
    );
    const exponentialAverage = getTimeAwareEma(
      chartEntries.map((entry, index) => ({
        date: entry.weighed_on,
        value: weights[index],
      }))
    );
    const chartDays = chartEntries.map((entry) =>
      dateKeyToChartDay(entry.weighed_on)
    );

    return {
      datasets: [
        {
          label: `Body Weight (${unit})`,
          data: weights.map((weight, index) => ({
            x: chartDays[index],
            y: weight,
          })),
          borderColor: lineColor,
          backgroundColor: fillColor,
          fill: false,
          tension: 0.3,
          order: 2,
        },
        ...(exponentialAverage ? [{
          label: '14-day EMA',
          data: exponentialAverage.map((average, index) => ({
            x: chartDays[index],
            y: average,
          })),
          borderColor: trendColor,
          backgroundColor: 'transparent',
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
          cubicInterpolationMode: 'monotone' as const,
          tension: 0.35,
          order: 1,
        }] : []),
        ...blocks.flatMap(block => {
          const visibleSegments = block.segments.filter(segment => !segment.superseded_at);
          return visibleSegments.map((segment, index) => ({
          label: `${block.name} plan${index > 0 ? ` adjustment ${index + 1}` : ''}`,
          data: trajectoryPoints(segment).map(point => ({ x: dateKeyToChartDay(point.date), y: formatWeightValue(point.weight_kg, weightSystem) })),
          borderColor: blockStatus(block, today) === 'active' && index === visibleSegments.length - 1 ? planColor : trendColor,
          backgroundColor: 'transparent',
          borderDash: [7, 5],
          borderWidth: blockStatus(block, today) === 'active' && index === visibleSegments.length - 1 ? 2.5 : 1.5,
          pointRadius: 0,
          fill: false,
          tension: 0,
          order: 0,
        }));
        }),
      ],
    };
  }, [blocks, chartEntries, theme, today, unit, weightSystem]);

  const activeBlock = blocks.find(block => blockStatus(block, today) === 'active');
  const actualTrend = emaAt(entries, today);
  const plannedTrend = activeBlock ? plannedWeightAt(activeBlock.segments, today) : null;
  const startTrend = activeBlock ? emaAt(entries, activeBlock.start_date) : null;
  const projectedEnd = activeBlock ? plannedWeightAt(activeBlock.segments, effectiveEnd(activeBlock)) : null;
  const measuredDuringBlock = activeBlock ? entries.filter(entry => entry.weighed_on >= activeBlock.start_date && entry.weighed_on <= today) : [];
  const firstMeasurement = measuredDuringBlock.length ? measuredDuringBlock.reduce((first, entry) => entry.weighed_on < first ? entry.weighed_on : first, measuredDuringBlock[0].weighed_on) : null;
  const lastMeasurement = measuredDuringBlock.length ? measuredDuringBlock.reduce((last, entry) => entry.weighed_on > last ? entry.weighed_on : last, measuredDuringBlock[0].weighed_on) : null;
  const actualWeeklyRate = firstMeasurement && lastMeasurement && daysBetween(firstMeasurement, lastMeasurement) >= 7
    ? ((emaAt(entries, lastMeasurement) ?? 0) - (emaAt(entries, firstMeasurement) ?? 0)) * 7 / daysBetween(firstMeasurement, lastMeasurement) : null;

  const closeDrawer = () => {
    setDrawerMode('closed');
    setEditingEntry(null);
    setWeightValue('');
    setWeighedOn(today);
  };

  const openAdd = () => {
    setEditingEntry(null);
    setWeightValue('');
    setWeighedOn(today);
    setDrawerMode('add');
  };

  const openEdit = (entry: WeightEntry) => {
    setEditingEntry(entry);
    setWeightValue(formatWeightDisplay(entry.weight_kg, weightSystem));
    setWeighedOn(entry.weighed_on);
    setDrawerMode('edit');
  };

  const validate = () => {
    const numericWeight = Number(weightValue);
    if (!weightValue || !Number.isFinite(numericWeight) || numericWeight <= 0) {
      return 'Enter a weight greater than zero.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weighedOn) || weighedOn > today) {
      return 'Choose today or an earlier date.';
    }
    return null;
  };

  const saveEntry = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      showAlert(validationError, { tone: 'error' });
      return;
    }

    setSaving(true);
    const weightKg = toStoredKilograms(Number(weightValue), weightSystem);
    const result = editingEntry
      ? await updateWeightEntry({
          id: editingEntry.id,
          userId,
          weightKg,
          weighedOn,
        })
      : await createWeightEntry({ userId, weightKg, weighedOn });
    setSaving(false);

    if (result.error || !result.data) {
      showAlert(result.error ?? 'Failed to save weigh-in.', { tone: 'error' });
      return;
    }

    setEntries((current) =>
      [
        ...current.filter((entry) => entry.id !== result.data?.id),
        result.data as WeightEntry,
      ].sort(timelineSort)
    );
    showAlert(editingEntry ? 'Weigh-in updated.' : 'Weigh-in added.', {
      tone: 'success',
    });
    if (editingEntry) {
      setEditingEntry(null);
      setDrawerMode('history');
    } else {
      closeDrawer();
    }
  };

  const removeEntry = async () => {
    if (!editingEntry) return;
    if (!window.confirm('Delete this weigh-in permanently?')) return;

    setSaving(true);
    const { error } = await deleteWeightEntry({
      id: editingEntry.id,
      userId,
    });
    setSaving(false);
    if (error) {
      showAlert(error, { tone: 'error' });
      return;
    }

    setEntries((current) =>
      current.filter((entry) => entry.id !== editingEntry.id)
    );
    setEditingEntry(null);
    setDrawerMode('history');
    showAlert('Weigh-in deleted.', { tone: 'success' });
  };

  const exportWeightData = () => {
    if (entries.length === 0) {
      showAlert('No weight entries are available to export.', { tone: 'error' });
      return;
    }
    downloadCsvFile(
      formatWeightEntriesAsCsv(entries, weightSystem),
      `iwynfitness-weight-${getLocalDateKey()}.csv`
    );
    showAlert('Exported weight data.', { tone: 'success' });
  };

  return (
    <section id="weight-tracking" className="account-section weight-tracking">
      <div className="account-section__heading">
        <div>
          <h2>Weight Tracking</h2>
        </div>
      </div>
      <div
        className="account-chart color-context color-context--raised"
        data-tone="workout"
        aria-label="Body weight chart"
        role="group"
      >
        <div className="weight-tracking__current" aria-label="Current trend weight">
          <span>Current trend</span>
          <strong>{actualTrend === null ? '—' : `${formatWeightDisplay(actualTrend, weightSystem)} ${unit}`}</strong>
        </div>
        <div className="account-chart__plot">
          {loading ? (
            <ChartSkeleton />
          ) : loadError ? (
            <p>{loadError}</p>
          ) : entries.length || blocks.some(block => block.segments.length > 0) ? (
            <Line plugins={[themeChartPlugin]}
              data={chartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: true, position: 'bottom' },
                  tooltip: {
                    callbacks: {
                      title: (items) => {
                        const day = items[0]?.parsed.x;
                        return typeof day === 'number' ? formatChartDay(day) : '';
                      },
                    },
                  },
                },
                scales: {
                  x: {
                    type: 'linear',
                    ticks: {
                      precision: 0,
                      callback: (value) => formatChartDay(Number(value)),
                    },
                  },
                  y: {
                    beginAtZero: false,
                    title: { display: true, text: unit },
                  },
                },
              }}
            />
          ) : (
            <p>No weigh-ins yet.</p>
          )}
        </div>
      </div>
      {activeBlock && plannedTrend !== null && <details className="weight-tracking__plan-feedback" aria-label="Training block weight plan">
        <summary>{activeBlock.name} weight plan</summary>
        <span>Planned trend today: {formatWeightDisplay(plannedTrend, weightSystem)} {unit}</span>
        {actualTrend !== null && <span>Actual trend: {formatWeightDisplay(actualTrend, weightSystem)} {unit} · Difference: {formatWeightDisplay(actualTrend - plannedTrend, weightSystem)} {unit}</span>}
        {actualTrend !== null && startTrend !== null && measuredDuringBlock.length > 0 && <span>Actual change: {formatWeightDisplay(actualTrend - startTrend, weightSystem)} {unit}</span>}
        {activeBlock.starting_weight_kg !== null && <span>Planned change: {formatWeightDisplay(plannedTrend - activeBlock.starting_weight_kg, weightSystem)} {unit}</span>}
        {actualWeeklyRate !== null && <span>Actual weekly change: {formatWeightDisplay(actualWeeklyRate, weightSystem)} {unit}/week</span>}
        {activeBlock.weekly_rate_kg !== null && <span>Target weekly change: {formatWeightDisplay(activeBlock.weekly_rate_kg, weightSystem)} {unit}/week</span>}
        {projectedEnd !== null && <span>Projected ending weight: {formatWeightDisplay(projectedEnd, weightSystem)} {unit}</span>}
      </details>}
      <div className="weight-tracking__actions">
        <WorkoutButton label="Add Weigh-in" onClick={openAdd} />
        <WorkoutButton label="Edit Weigh-ins" variant="secondary" onClick={() => setDrawerMode('history')} />
        <WorkoutButton label="Export Weight Data" icon={<Download size={18} />} variant="secondary" onClick={exportWeightData} />
      </div>
      <Drawer
        isOpen={drawerMode !== 'closed'}
        onClose={closeDrawer}
        width={440}
        tone="workout"
      >
        {drawerMode === 'history' ? (
          <div className="weight-history" data-tone="workout">
            <div className="weight-drawer__header">
              <h2>Edit weigh-ins</h2>
              <p>Select an entry to update or delete it.</p>
            </div>
            {entries.length ? (
              <div className="weight-history__list">
                {[...entries].sort(historySort).map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    onClick={() => openEdit(entry)}
                  >
                    <span>
                      {new Intl.DateTimeFormat('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      }).format(new Date(`${entry.weighed_on}T00:00:00`))}
                    </span>
                    <strong>
                      {formatWeightDisplay(entry.weight_kg, weightSystem)} {unit}
                    </strong>
                  </button>
                ))}
              </div>
            ) : (
              <p>No weigh-ins to edit.</p>
            )}
          </div>
        ) : (
          <form
            className="weight-editor"
            data-tone="workout"
            onSubmit={saveEntry}
          >
            <div className="weight-drawer__header">
              <h2>{editingEntry ? 'Edit weigh-in' : 'Add weigh-in'}</h2>
              <p>Weights are stored securely and shown in your preferred unit.</p>
            </div>
            <label className="weight-editor__weight">
              <span>Weight</span>
              <span className="metric-field">
                <WeightNumberInput
                  value={weightValue}
                  onChange={setWeightValue}
                />
                <span className="metric-field__label">{unit}</span>
              </span>
            </label>
            <label>
              <span>Date</span>
              <div className="weight-editor__date-row">
                <input
                  aria-label="Date"
                  type="date"
                  max={today}
                  value={weighedOn}
                  onChange={(event) => setWeighedOn(event.target.value)}
                />
                <WorkoutButton label="Today" variant="secondary" onClick={() => setWeighedOn(today)} />
              </div>
            </label>
            <div className="weight-editor__actions">
              <WorkoutButton
                label="Save"
                type="submit"
                loading={saving}
                loadingLabel="Saving..."
              />
              <WorkoutButton
                label="Cancel"
                variant="secondary"
                disabled={saving}
                onClick={() =>
                  editingEntry ? setDrawerMode('history') : closeDrawer()
                }
              />
              {editingEntry && (
                <WorkoutButton
                  label="Delete"
                  variant="secondary"
                  intent="danger"
                  disabled={saving}
                  onClick={removeEntry}
                />
              )}
            </div>
          </form>
        )}
      </Drawer>
    </section>
  );
}
