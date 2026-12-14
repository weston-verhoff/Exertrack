import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Drawer } from './Drawer';
import { WorkoutButton } from './WorkoutButton';
import { WorkoutNotesEditor } from './WorkoutNotesEditor';
import { useTemplates } from '../hooks/useTemplates';
import { useExercises } from '../hooks/useExercises';
import { WeightSystem } from '../services/accountService';
import { fetchWeightEntries, WeightEntry } from '../services/weightService';
import { fetchAnalyticsWorkouts, WorkoutDetailSummary } from '../services/workoutService';
import { fetchWorkoutExportData } from '../services/workoutExportService';
import { BlockPayload, deleteTrainingBlock, endBlockEarly, finalizeBlockAnchor, resetBlockTrajectory, saveTrainingBlock } from '../services/trainingBlockService';
import { addDays, blockProgress, blockStatus, conflictingBlock, daysBetween, effectiveEnd, emaAt, nextAvailableBlockStart, plannedWeightAt, projectedWeight, signedRate, TrainingBlock, TemplateSnapshot } from '../utils/trainingBlocks';
import { formatWeightDisplay, fromStoredKilograms, getLocalDateKey, getWeightUnit, toStoredKilograms } from '../utils/weightTracking';
import { getBlockTrainingOutcomes } from '../utils/accountMetrics';
import { buildTrainingBlockExportFilename, downloadTextFile, filterWorkoutsForExport, formatWorkoutsAsText } from '../utils/workoutExport';
import '../styles/training-blocks.css';

const phaseLabels = { fat_loss: 'Fat loss', maintenance: 'Maintenance', mass_gaining: 'Mass gaining' };
const statusLabels = { upcoming: 'Upcoming', active: 'Active', completed: 'Completed', ended_early: 'Ended Early' };
const dateLabel = (value: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T12:00:00`));
const isOneDecimalInput = (value: string) => /^\d+(?:\.\d?)?$/.test(value);
const isTwoDecimalInput = (value: string) => /^\d+(?:\.\d{0,2})?$/.test(value);

type Draft = BlockPayload;
const blankDraft = (startDate: string): Draft => ({
  name: '', phase: 'maintenance', start_date: startDate, planned_end_date: addDays(startDate, 55),
  template_snapshots: [], priority_muscles: [], planning_notes: '', retrospective_notes: '',
  weekly_rate_kg: null, starting_weight_kg: null, anchor_source: null,
});

function BlockMetrics({ block, entries, weightSystem, workouts }: { block: TrainingBlock; entries: WeightEntry[]; weightSystem: WeightSystem; workouts: WorkoutDetailSummary[] }) {
  const today = getLocalDateKey();
  const end = effectiveEnd(block);
  const current = today < end ? today : end;
  const trend = emaAt(entries, current);
  const startTrend = emaAt(entries, block.start_date);
  const endTrend = emaAt(entries, end);
  const planned = plannedWeightAt(block.segments, current);
  const plannedEnd = plannedWeightAt(block.segments, end);
  const { strengthDays, strengthSets: sets, cardioSeconds, muscleSets } = getBlockTrainingOutcomes(workouts, block.start_date, current);
  const blockMeasurements = entries.filter(entry => entry.weighed_on >= block.start_date && entry.weighed_on <= current).sort((a, b) => a.weighed_on.localeCompare(b.weighed_on));
  const firstMeasured = blockMeasurements[0]?.weighed_on;
  const lastMeasured = blockMeasurements[blockMeasurements.length - 1]?.weighed_on;
  const actualRate = firstMeasured && lastMeasured && daysBetween(firstMeasured, lastMeasured) >= 7
    ? ((emaAt(entries, lastMeasured) ?? 0) - (emaAt(entries, firstMeasured) ?? 0)) * 7 / daysBetween(firstMeasured, lastMeasured) : null;
  const unit = getWeightUnit(weightSystem);
  const rate = (value: number) => `${fromStoredKilograms(value, weightSystem).toFixed(2)} ${unit}/week`;
  const weight = (value: number) => `${formatWeightDisplay(value, weightSystem)} ${unit}`;
  return <dl className="training-block__metrics">
    {block.starting_weight_kg !== null && <><dt>Starting weight</dt><dd>{weight(block.starting_weight_kg)}</dd></>}
    {startTrend !== null && <><dt>Starting trend weight</dt><dd>{weight(startTrend)}</dd></>}
    {trend !== null && <><dt>Current trend weight</dt><dd>{weight(trend)}</dd></>}
    {planned !== null && <><dt>Planned current weight</dt><dd>{weight(planned)}</dd></>}
    {plannedEnd !== null && <><dt>Projected ending weight</dt><dd>{weight(plannedEnd)}</dd></>}
    {block.weekly_rate_kg !== null && <><dt>Target weekly change</dt><dd>{rate(block.weekly_rate_kg)}</dd></>}
    {actualRate !== null && <><dt>Actual weekly change</dt><dd>{rate(actualRate)}</dd></>}
    {trend !== null && startTrend !== null && blockMeasurements.length > 0 && <><dt>Actual change</dt><dd>{weight(trend - startTrend)}</dd></>}
    {planned !== null && block.starting_weight_kg !== null && <><dt>Planned change</dt><dd>{weight(planned - block.starting_weight_kg)}</dd></>}
    {trend !== null && planned !== null && <><dt>Actual versus plan</dt><dd>{weight(trend - planned)}</dd></>}
    {blockStatus(block, today) !== 'upcoming' && <><dt>Strength training days</dt><dd>{strengthDays}</dd><dt>Completed strength sets</dt><dd>{sets}</dd><dt>Average weekly strength sets</dt><dd>{(sets * 7 / Math.max(7, daysBetween(block.start_date, current) + 1)).toFixed(1)}</dd><dt>Completed cardio</dt><dd>{Math.round(cardioSeconds / 60)} min</dd></>}
    {muscleSets.size > 0 && <>
      <dt className="training-block__metrics-wide">Muscle group sets</dt>
      <dd className="training-block__metrics-wide training-block__muscle-sets">
        {Array.from(muscleSets.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([muscle, count]) =>
          <span key={muscle}>{muscle}: {count}</span>
        )}
      </dd>
    </>}
    {blockStatus(block, today) !== 'active' && <><dt>Actual block duration</dt><dd>{daysBetween(block.start_date, end) + 1} days</dd></>}
    {blockStatus(block, today) !== 'active' && plannedEnd !== null && block.starting_weight_kg !== null && <><dt>Planned weight change</dt><dd>{weight(plannedEnd - block.starting_weight_kg)}</dd></>}
    {blockStatus(block, today) !== 'active' && endTrend !== null && <><dt>Ending trend weight</dt><dd>{weight(endTrend)}</dd></>}
  </dl>;
}

export function TrainingBlocksFeature({ userId, weightSystem, blocks, onRefresh, workouts = [], entry = false, openId, onClose }: {
  userId: string; weightSystem: WeightSystem; blocks: TrainingBlock[]; onRefresh: () => Promise<void>;
  workouts?: WorkoutDetailSummary[]; entry?: boolean; openId?: string | null; onClose?: () => void;
}) {
  const today = getLocalDateKey();
  const [entries, setEntries] = useState<WeightEntry[]>([]);
  const [calendarWorkouts, setCalendarWorkouts] = useState<WorkoutDetailSummary[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const { templates, groups } = useTemplates(editorOpen || drawerOpen);
  const { exercises } = useExercises(editorOpen);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(blankDraft(today));
  const [weightInput, setWeightInput] = useState('');
  const [rateInput, setRateInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetWeight, setResetWeight] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const unit = getWeightUnit(weightSystem);
  const active = blocks.find(block => blockStatus(block, today) === 'active');
  const upcoming = [...blocks].filter(block => blockStatus(block, today) === 'upcoming').sort((a, b) => a.start_date.localeCompare(b.start_date));
  const selected = blocks.find(block => block.id === selectedId) ?? null;
  const editing = blocks.find(block => block.id === editingId) ?? null;
  const muscles = useMemo(() => Array.from(new Set(exercises.filter(exercise => exercise.exercise_type === 'strength').map(exercise => exercise.target_muscle as string).filter(Boolean))).sort(), [exercises]);

  useEffect(() => { let mounted = true; fetchWeightEntries({ userId }).then(result => { if (mounted) setEntries(result.data ?? []); }); return () => { mounted = false; }; }, [userId]);
  useEffect(() => { if (entry) return; let mounted = true; fetchAnalyticsWorkouts({ userId }).then(result => { if (mounted) setCalendarWorkouts(result.data ?? []); }); return () => { mounted = false; }; }, [entry, userId]);
  useEffect(() => { if (openId) { setSelectedId(openId); setDrawerOpen(true); } }, [openId]);
  useEffect(() => {
    const due = blocks.filter(block => block.starting_weight_kg === null && block.start_date <= today);
    due.forEach(block => {
      const anchor = emaAt(entries, block.start_date);
      if (anchor !== null) void finalizeBlockAnchor(block.id, anchor).then(result => { if (!result) void onRefresh(); });
    });
  }, [blocks, entries, today, onRefresh]);
  useEffect(() => {
    if (!editorOpen && !resetOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [contenteditable="true"]') ?? []);
    focusable()[0]?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) { setEditorOpen(false); setResetOpen(false); }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', handler);
    return () => { window.removeEventListener('keydown', handler); previousFocus?.focus(); };
  }, [editorOpen, resetOpen, saving]);

  const closeDrawer = () => { setDrawerOpen(false); setSelectedId(null); onClose?.(); };
  const openEditor = (block?: TrainingBlock, start?: string) => {
    const next = block ? { ...block, template_snapshots: block.template_snapshots ?? [], priority_muscles: block.priority_muscles ?? [] } : blankDraft(nextAvailableBlockStart(blocks, start ?? today));
    setEditingId(block?.id ?? null);
    setDraft(next);
    setWeightInput(next.starting_weight_kg === null || (block && block.anchor_source === 'ema') ? '' : String(Number(fromStoredKilograms(next.starting_weight_kg, weightSystem).toFixed(1))));
    setRateInput(next.weekly_rate_kg === null ? '' : String(Number(fromStoredKilograms(Math.abs(next.weekly_rate_kg), weightSystem).toFixed(2))));
    setStep(0); setError(''); setEditorOpen(true);
  };
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }));
  const selectedTemplateIds = new Set(draft.template_snapshots.map(template => template.id));
  const toggleTemplate = (snapshot: TemplateSnapshot) => update('template_snapshots', selectedTemplateIds.has(snapshot.id) ? draft.template_snapshots.filter(template => template.id !== snapshot.id) : [...draft.template_snapshots, snapshot]);
  const addGroup = (id: string) => {
    const group = groups.find(item => item.id === id);
    if (!group) return;
    const selected = templates.filter(template => template.group_id === id).map(template => ({ id: template.id, name: template.name, group_id: id, group_name: group.name }));
    update('template_snapshots', [...draft.template_snapshots.filter(template => !selected.some(item => item.id === template.id)), ...selected]);
  };
  const validateDetails = () => {
    if (!draft.name.trim()) return 'Enter a block name.';
    if (!draft.start_date || !draft.planned_end_date || draft.planned_end_date < draft.start_date) return 'End date must be on or after start date.';
    const conflict = conflictingBlock(blocks, draft.start_date, draft.planned_end_date, editingId ?? undefined);
    return conflict ? `Dates overlap with ${conflict.name} (${dateLabel(conflict.start_date)}–${dateLabel(effectiveEnd(conflict))}).` : '';
  };
  const advanceStep = () => {
    const message = step === 0 ? validateDetails() : '';
    if (message) setError(message);
    else { setStep(current => Math.min(2, current + 1)); setError(''); }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (step < 2) { advanceStep(); return; }
    const detailError = validateDetails();
    if (detailError) { setStep(0); setError(detailError); return; }
    const weight = weightInput ? Number(weightInput) : null;
    const magnitude = rateInput ? Number(rateInput) : null;
    if (weight !== null && (!Number.isFinite(weight) || weight <= 0 || !isOneDecimalInput(weightInput))) { setError('Enter a positive starting weight with up to one decimal place.'); return; }
    if (magnitude !== null && (!Number.isFinite(magnitude) || magnitude < 0 || !isTwoDecimalInput(rateInput))) { setError('Enter a weekly change with up to two decimal places.'); return; }
    const auto = weight === null && draft.start_date <= today ? emaAt(entries, draft.start_date) : null;
    const anchorWeight = weight !== null ? toStoredKilograms(weight, weightSystem) : editing ? editing.starting_weight_kg : auto;
    const anchorSource = weight !== null ? 'manual' : editing ? editing.anchor_source : auto === null ? null : 'ema';
    const payload: Draft = { ...draft, name: draft.name.trim(), starting_weight_kg: anchorWeight, anchor_source: anchorSource, weekly_rate_kg: signedRate(draft.phase, draft.phase === 'maintenance' ? 0 : magnitude === null ? null : toStoredKilograms(magnitude, weightSystem)) };
    setSaving(true); setError('');
    const result = await saveTrainingBlock(editingId, payload);
    setSaving(false);
    if (result.error) { setError(result.error); return; }
    setEditorOpen(false); await onRefresh();
    if (result.data) { setSelectedId(result.data); setDrawerOpen(true); }
  };
  const destroy = async () => { if (!selected || !window.confirm(`Delete ${selected.name}? Workouts, templates, and weigh-ins will remain.`)) return; const result = await deleteTrainingBlock(selected.id); if (result) { setError(result); return; } closeDrawer(); await onRefresh(); };
  const exportBlockWorkouts = async () => {
    if (!selected || exporting) return;
    setExporting(true); setError('');
    try {
      const result = await fetchWorkoutExportData({ userId });
      if (result.error || !result.data) { setError(result.error ?? 'Failed to export workouts. Please try again.'); return; }
      const blockWorkouts = filterWorkoutsForExport({ workouts: result.data, scope: 'training-block', startDate: selected.start_date, endDate: effectiveEnd(selected) });
      if (blockWorkouts.length === 0) { setError('No workouts are available for this block.'); return; }
      downloadTextFile({ content: formatWorkoutsAsText(blockWorkouts), filename: buildTrainingBlockExportFilename(selected) });
    } catch (error) {
      console.error('Failed to export block workouts.', error);
      setError('Failed to export workouts. Please try again.');
    } finally {
      setExporting(false);
    }
  };
  const endEarly = async () => { if (!selected || !window.confirm(`End ${selected.name} today? The original planned end date will be kept.`)) return; const result = await endBlockEarly(selected.id, today); if (result) { setError(result); return; } await onRefresh(); };
  const doReset = async () => { if (!selected) return; const value = Number(resetWeight); if (!Number.isFinite(value) || value <= 0) { setError('Enter a positive anchor weight.'); return; } setSaving(true); const result = await resetBlockTrajectory(selected.id, toStoredKilograms(value, weightSystem), today); setSaving(false); if (result) { setError(result); return; } setResetOpen(false); await onRefresh(); };
  const resetTrend = selected ? emaAt(entries, today) : null;
  const resetOld = selected ? plannedWeightAt(selected.segments, today) : null;
  const resetOldEnd = selected ? plannedWeightAt(selected.segments, effectiveEnd(selected)) : null;
  const resetNewEnd = selected && resetWeight && selected.weekly_rate_kg !== null ? projectedWeight({ anchor_date: today, anchor_weight_kg: toStoredKilograms(Number(resetWeight), weightSystem), rate_kg_per_week: selected.weekly_rate_kg }, selected.planned_end_date) : null;
  const ordered = [...blocks].sort((a, b) => {
    const rank = { active: 0, upcoming: 1, completed: 2, ended_early: 2 };
    const difference = rank[blockStatus(a, today)] - rank[blockStatus(b, today)];
    return difference || (rank[blockStatus(a, today)] === 1 ? a.start_date.localeCompare(b.start_date) : b.start_date.localeCompare(a.start_date));
  });

  return <>
    {entry && <section className="account-section training-block-entry" aria-label="Training blocks">
      {active ? <article className="training-block-card color-context color-context--raised" data-tone="workout">
        <div className="training-block-card__progress" role="progressbar" aria-label="Block time elapsed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={blockProgress(active, today)}><span style={{ width: `${blockProgress(active, today)}%` }} /></div>
        <div className="training-block-card__body"><span className="training-block__eyebrow">Active training block · {phaseLabels[active.phase]}</span><h2>{active.name}</h2>
          <p>{dateLabel(active.start_date)} – {dateLabel(active.planned_end_date)} · Week {Math.ceil((daysBetween(active.start_date, today) + 1) / 7)} of {Math.ceil((daysBetween(active.start_date, active.planned_end_date) + 1) / 7)} · {blockProgress(active, today)}% elapsed</p>
          {upcoming[0] && <p className="training-block-card__next">Next: {upcoming[0].name} · {dateLabel(upcoming[0].start_date)}</p>}
          <div className="training-block__actions"><WorkoutButton label="Edit Block" onClick={() => openEditor(active)} /><WorkoutButton label="Plan a New Block" variant="secondary" onClick={() => openEditor(undefined, addDays(active.planned_end_date, 1))} /><WorkoutButton label="View All Blocks" variant="quiet" onClick={() => { setSelectedId(null); setDrawerOpen(true); }} /></div>
        </div>
        <details className="training-block-card__metrics"><summary>Block metrics</summary><BlockMetrics block={active} entries={entries} weightSystem={weightSystem} workouts={workouts} />
          {active.priority_muscles.length > 0 && <p>Priority muscles: {active.priority_muscles.join(', ')}</p>}
          {active.template_snapshots.length > 0 && <p>Templates: {active.template_snapshots.map(item => item.name).join(', ')}</p>}
        </details>
      </article> : <div className="training-block-entry__empty">
        {upcoming[0] && <button type="button" className="training-block-entry__preview" onClick={() => { setSelectedId(upcoming[0].id); setDrawerOpen(true); }}>Upcoming: <strong>{upcoming[0].name}</strong> starts {dateLabel(upcoming[0].start_date)}</button>}
        <WorkoutButton label={upcoming.length ? 'Plan a New Block' : 'Start New Block'} onClick={() => openEditor()} />
        {blocks.length > 0 && <WorkoutButton label="View All Blocks" variant="secondary" onClick={() => { setSelectedId(null); setDrawerOpen(true); }} />}
      </div>}
    </section>}

    <Drawer isOpen={drawerOpen} onClose={closeDrawer} width={520} tone="workout">
      {selected ? <div className="training-block-drawer">
        <button type="button" className="training-block__back" onClick={() => setSelectedId(null)}>← All blocks</button>
        <span className="training-block__eyebrow">{statusLabels[blockStatus(selected, today)]} · {phaseLabels[selected.phase]}</span>
        <h2>{selected.name}</h2><p>{dateLabel(selected.start_date)} – {dateLabel(effectiveEnd(selected))}</p>
        {selected.effective_end_date && <p>Original planned end: {dateLabel(selected.planned_end_date)}</p>}
        <p>{daysBetween(selected.start_date, effectiveEnd(selected)) + 1} days</p>
        {selected.priority_muscles.length > 0 && <p><strong>Priority muscles:</strong> {selected.priority_muscles.join(', ')}</p>}
        <h3>Associated templates</h3>
        {selected.template_snapshots.length ? <ul>{selected.template_snapshots.map(template => <li key={template.id}><a aria-disabled={!templates.some(item => item.id === template.id)} href={templates.some(item => item.id === template.id) ? '/templates' : undefined}>{template.name}{!templates.some(item => item.id === template.id) ? ' (unavailable or archived)' : ''}</a></li>)}</ul> : <p>No templates associated.</p>}
        {selected.planning_notes && <><h3>Planning notes</h3><div className="training-block__notes"><WorkoutNotesEditor value={selected.planning_notes} disabled ariaLabel="Planning notes" /></div></>}
        <h3>Metrics and outcomes</h3><BlockMetrics block={selected} entries={entries} weightSystem={weightSystem} workouts={entry ? workouts : calendarWorkouts} />
        {selected.segments.length > 0 && <><h3>Trajectory adjustments</h3><ul>{selected.segments.map(segment => <li key={segment.id}>{dateLabel(segment.anchor_date)}: {formatWeightDisplay(segment.anchor_weight_kg, weightSystem)} {unit}, {fromStoredKilograms(segment.rate_kg_per_week, weightSystem).toFixed(2)} {unit}/week through {dateLabel(segment.end_date)}</li>)}</ul></>}
        {selected.retrospective_notes && <><h3>Retrospective notes</h3><WorkoutNotesEditor value={selected.retrospective_notes} disabled ariaLabel="Retrospective notes" /></>}
        {error && <p role="alert">{error}</p>}
        <div className="training-block__actions"><WorkoutButton label="Export Training Data" variant="secondary" loading={exporting} onClick={() => void exportBlockWorkouts()} /><WorkoutButton label="Edit Block" onClick={() => openEditor(selected)} />{blockStatus(selected, today) === 'active' && <WorkoutButton label="End Block Early" variant="secondary" intent="danger" onClick={endEarly} />}{blockStatus(selected, today) === 'active' && selected.weekly_rate_kg !== null && <WorkoutButton label="Reset Planned Weight Trend" variant="secondary" onClick={() => { setResetWeight(resetTrend === null ? '' : formatWeightDisplay(resetTrend, weightSystem)); setResetOpen(true); setError(''); }} />}<WorkoutButton label="Delete Block" variant="secondary" intent="danger" onClick={destroy} /></div>
      </div> : <div className="training-block-drawer"><h2>All Training Blocks</h2>{ordered.length ? <div className="training-block__list">{ordered.map(block => <button type="button" key={block.id} onClick={() => setSelectedId(block.id)}><strong>{block.name}</strong><span>{dateLabel(block.start_date)} – {dateLabel(effectiveEnd(block))}</span><small>{statusLabels[blockStatus(block, today)]}</small></button>)}</div> : <p>No training blocks yet.</p>}<WorkoutButton label="Plan a New Block" onClick={() => openEditor()} /></div>}
    </Drawer>

    {editorOpen && createPortal(<div className="training-block-modal__backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setEditorOpen(false); }}><div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="training-block-modal-title" className="training-block-modal color-context color-context--raised" data-tone="workout"><form onSubmit={save}>
      <div className="training-block-modal__header"><h2 id="training-block-modal-title">{editing ? 'Edit Block' : 'Start New Block'}</h2><button type="button" aria-label="Close" onClick={() => setEditorOpen(false)}>×</button></div>
      <p className="training-block__eyebrow">Step {step + 1} of 3 · {['Block details', 'Training objectives', 'Weight objectives and notes'][step]}</p>
      {step === 0 && <div className="training-block-modal__fields"><label>Block name<input required maxLength={120} value={draft.name} onChange={event => update('name', event.target.value)} /></label><label>Phase type<select value={draft.phase} onChange={event => update('phase', event.target.value as Draft['phase'])}><option value="fat_loss">Fat loss</option><option value="maintenance">Maintenance</option><option value="mass_gaining">Mass gaining</option></select></label><label>Start date<input required type="date" value={draft.start_date} onChange={event => update('start_date', event.target.value)} /></label><label>End date<input required type="date" min={draft.start_date} value={draft.planned_end_date} onChange={event => update('planned_end_date', event.target.value)} /></label>{draft.start_date && draft.planned_end_date >= draft.start_date && <p>Duration: {daysBetween(draft.start_date, draft.planned_end_date) + 1} days</p>}</div>}
      {step === 1 && <div className="training-block-modal__fields"><label>Template group<select value="" onChange={event => addGroup(event.target.value)}><option value="">Select a group</option>{groups.map(group => <option value={group.id} key={group.id}>{group.name}</option>)}</select></label><fieldset><legend>Workout templates</legend>{templates.length ? templates.map(template => <label className="training-block__check" key={template.id}><input type="checkbox" checked={selectedTemplateIds.has(template.id)} onChange={() => toggleTemplate({ id: template.id, name: template.name, group_id: template.group_id, group_name: groups.find(group => group.id === template.group_id)?.name ?? null })} />{template.name}</label>) : <p>No templates available.</p>}</fieldset><fieldset><legend>Priority muscle groups</legend>{muscles.length ? muscles.map(muscle => <label className="training-block__check" key={muscle}><input type="checkbox" checked={draft.priority_muscles.includes(muscle)} onChange={() => update('priority_muscles', draft.priority_muscles.includes(muscle) ? draft.priority_muscles.filter(item => item !== muscle) : [...draft.priority_muscles, muscle])} />{muscle}</label>) : <p>No muscle groups available.</p>}</fieldset></div>}
      {step === 2 && <div className="training-block-modal__fields">
        <label>Desired weekly change ({unit}/week)<input type="number" min="0" step="0.01" value={draft.phase === 'maintenance' && rateInput === '' ? '0' : rateInput} disabled={draft.phase === 'maintenance'} onChange={event => { if (event.target.value === '' || isTwoDecimalInput(event.target.value)) setRateInput(event.target.value); }} /></label>
        <label>Starting weight ({unit})<input type="number" min="0.1" step="0.1" placeholder={draft.start_date <= today ? (() => { const value = emaAt(entries, draft.start_date); return value === null ? 'Recent average unavailable' : `Recent average: ${formatWeightDisplay(value, weightSystem)}`; })() : 'Uses recent average at block start'} value={weightInput} onChange={event => { if (event.target.value === '' || isOneDecimalInput(event.target.value)) setWeightInput(event.target.value); }} /></label>
        {(() => { const start = weightInput ? toStoredKilograms(Number(weightInput), weightSystem) : editing?.starting_weight_kg ?? (draft.start_date <= today ? emaAt(entries, draft.start_date) : null); const magnitude = draft.phase === 'maintenance' ? 0 : rateInput ? toStoredKilograms(Number(rateInput), weightSystem) : null; const rate = signedRate(draft.phase, magnitude); return start !== null && rate !== null ? <p>Projected ending weight: {formatWeightDisplay(start + rate * daysBetween(draft.start_date, draft.planned_end_date) / 7, weightSystem)} {unit}</p> : <p>A projection appears when a starting weight and weekly change are available.</p>; })()}
        <label>Planning notes</label><WorkoutNotesEditor value={draft.planning_notes} onChange={value => update('planning_notes', value)} ariaLabel="Planning notes" />{editing && blockStatus(editing, today) !== 'active' && <><label>Retrospective notes</label><WorkoutNotesEditor value={draft.retrospective_notes} onChange={value => update('retrospective_notes', value)} ariaLabel="Retrospective notes" /></>}{editing && blockStatus(editing, today) === 'active' && editing.weekly_rate_kg !== null && <WorkoutButton label="Reset Planned Weight Trend" variant="secondary" onClick={() => { setSelectedId(editing.id); setDrawerOpen(true); setEditorOpen(false); setResetWeight(emaAt(entries, today) === null ? '' : formatWeightDisplay(emaAt(entries, today)!, weightSystem)); setResetOpen(true); }} />}
      </div>}
      {error && <p role="alert" className="training-block__error">{error}</p>}
      <div className="training-block__actions"><WorkoutButton label="Cancel" variant="quiet" onClick={() => setEditorOpen(false)} />{step > 0 && <WorkoutButton label="Back" variant="secondary" onClick={() => { setStep(step - 1); setError(''); }} />}{step < 2 ? <WorkoutButton key={`next-${step}`} label="Next" type="button" onClick={event => { event.preventDefault(); advanceStep(); }} /> : <WorkoutButton key="submit-block" label={editing ? 'Save Block' : 'Create Block'} loading={saving} type="submit" />}</div>
    </form></div></div>, document.body)}

    {resetOpen && selected && createPortal(<div className="training-block-modal__backdrop"><div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="training-block-reset-title" className="training-block-modal color-context color-context--raised" data-tone="workout"><h2 id="training-block-reset-title">Reset Planned Weight Trend</h2><p>This changes the plan from today. Historical weigh-ins and earlier plan segments remain.</p><dl className="training-block__metrics"><dt>Current planned weight</dt><dd>{resetOld === null ? 'Unavailable' : `${formatWeightDisplay(resetOld, weightSystem)} ${unit}`}</dd><dt>Actual trend weight</dt><dd>{resetTrend === null ? 'Unavailable' : `${formatWeightDisplay(resetTrend, weightSystem)} ${unit}`}</dd><dt>Existing projected end</dt><dd>{resetOldEnd === null ? 'Unavailable' : `${formatWeightDisplay(resetOldEnd, weightSystem)} ${unit}`}</dd><dt>New projected end</dt><dd>{resetNewEnd === null ? 'Enter anchor weight' : `${formatWeightDisplay(resetNewEnd, weightSystem)} ${unit}`}</dd><dt>Weekly change</dt><dd>{selected.weekly_rate_kg === null ? 'None' : `${fromStoredKilograms(selected.weekly_rate_kg, weightSystem).toFixed(2)} ${unit}/week`}</dd><dt>Block end</dt><dd>{dateLabel(selected.planned_end_date)}</dd></dl><label>New anchor weight ({unit})<input type="number" min="0.01" step="0.01" value={resetWeight} onChange={event => setResetWeight(event.target.value)} /></label>{error && <p role="alert">{error}</p>}<div className="training-block__actions"><WorkoutButton label="Cancel" variant="secondary" onClick={() => setResetOpen(false)} /><WorkoutButton label="Confirm Reset" loading={saving} onClick={doReset} /></div></div></div>, document.body)}
  </>;
}
