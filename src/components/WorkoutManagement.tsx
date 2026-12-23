import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { WorkoutExercise, WorkoutSet } from '../types/workout';
import { useAuth } from '../context/AuthContext';
import { useSystemAlerts } from '../context/SystemAlertContext';
import { getAccountSettings } from '../services/accountService';
import { duplicateWorkoutFromExercises, fetchOtherInProgressWorkout, fetchPreviousExercisePerformance, PreviousExercisePerformance, saveWorkout, updateWorkoutStatus } from '../services/workoutService';
import { getWeightUnitLabel } from '../utils/unitPreferences';
import { supabase } from '../supabase/client';
import { WorkoutButton } from './WorkoutButton';
import { WorkoutNotesEditor } from './WorkoutNotesEditor';
import { WorkoutStartCard } from './WorkoutProgressBanner';

interface Props {
  workoutId: string; date: string; status?: string; notes?: string | null;
  exercises: WorkoutExercise[]; isSaving?: boolean;
  onDateChange: (date: string) => void; onNotesChange?: (notes: string) => void;
  onSave: () => Promise<boolean>; onStatusChange: (status: string) => void;
  onOtherWorkoutStatusChange?: (workoutId: string, status: string) => void;
  onDelete: () => void; onClose?: () => void; onStartExecution?: () => void; fullPage?: boolean; autoStart?: boolean;
}

function target(set: WorkoutSet, cardio: boolean, unit: string, status: string) {
  const planned = status === 'scheduled' || status === 'planned';
  const useLegacyValues = planned || (status === 'in_progress' && !set.completed);
  if (cardio) {
    const duration = set.target_duration_seconds ?? (useLegacyValues ? set.duration_seconds : null);
    const distance = set.target_distance_value ?? (useLegacyValues ? set.distance_value : null);
    return [duration != null ? `${Math.round(duration / 60)} min` : null, distance != null ? `${distance} ${set.distance_unit ?? ''}` : null].filter(Boolean).join(' · ') || (planned ? 'No target' : 'Target not recorded');
  }
  const reps = set.target_reps ?? (useLegacyValues ? set.reps : null);
  const weight = set.target_weight ?? (useLegacyValues ? set.weight : null);
  return [reps != null ? `${reps} reps` : null, weight != null ? `${weight} ${unit}` : null].filter(Boolean).join(' · ') || (planned ? 'No target' : 'Target not recorded');
}

function previousResult(set: WorkoutSet, cardio: boolean, unit: string) {
  if (cardio) return [set.duration_seconds != null ? `${Math.round(set.duration_seconds / 60)} min` : null, set.distance_value != null ? `${set.distance_value} ${set.distance_unit ?? ''}`.trim() : null].filter(Boolean).join(' · ');
  return [set.reps != null ? `${set.reps} reps` : null, set.weight != null ? `${set.weight} ${unit}` : null].filter(Boolean).join(' · ');
}

function formatWorkoutDate(date: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return parts ? `${parts[2]}/${parts[3]}/${parts[1]}` : date;
}

export function WorkoutManagement({ workoutId, date, status = 'scheduled', notes, exercises, isSaving, onDateChange, onNotesChange, onSave, onStatusChange, onOtherWorkoutStatusChange, onDelete, onClose, onStartExecution, fullPage, autoStart = false }: Props) {
  const navigate = useNavigate();
  const { user, userId } = useAuth();
  const { showAlert } = useSystemAlerts();
  const [busy, setBusy] = useState(false);
  const [moreActionsAbove, setMoreActionsAbove] = useState(false);
  const [conflict, setConflict] = useState<{ id: string; date: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<'start' | 'status' | null>(null);
  const [history, setHistory] = useState<Record<string, PreviousExercisePerformance>>({});
  const [historyError, setHistoryError] = useState(false);
  const autoStartRequested = useRef(false);
  const lifecycleStatus = (status ?? 'scheduled').trim().toLowerCase();
  const isCompleted = lifecycleStatus === 'completed';
  const exerciseKey = Array.from(new Set(exercises.map(ex => ex.exercise_id))).join('|');
  useEffect(() => {
    setHistory({});
    setHistoryError(false);
    if (!userId || !exerciseKey || isCompleted) return;
    let cancelled = false;
    void fetchPreviousExercisePerformance({ userId, workoutId, date, exerciseIds: exerciseKey.split('|') }).then(result => {
      if (cancelled) return;
      if (result.error) setHistoryError(true);
      else setHistory(result.data ?? {});
    });
    return () => { cancelled = true; };
  }, [userId, workoutId, date, exerciseKey, isCompleted]);
  const legacyInProgress = (() => {
    try { return JSON.parse(window.localStorage.getItem(`workout-progress:${userId ?? 'guest'}:${workoutId}`) ?? '{}').active === true; }
    catch { return false; }
  })();
  const unit = getWeightUnitLabel(user ? getAccountSettings(user).weightSystem : 'imperial');
  const strength = exercises.filter(ex => ex.exercise?.exercise_type !== 'cardio');
  const byMuscle = strength.reduce<Record<string, number>>((counts, ex) => {
    const muscle = ex.exercise?.target_muscle ?? 'Unknown';
    counts[muscle] = (counts[muscle] ?? 0) + ex.workout_sets.length;
    return counts;
  }, {});

  const openExecution = () => {
    if (onStartExecution) onStartExecution(); else { onClose?.(); navigate(`/workout/${workoutId}/active`); }
  };

  const activate = async (action: 'start' | 'status') => {
    if (!userId) return;
    if (action === 'start') {
      const snapshot = exercises.map(ex => ({ ...ex, workout_sets: ex.workout_sets.map(set => ({
        ...set,
        target_reps: set.target_reps ?? set.reps ?? null,
        target_weight: set.target_weight ?? set.weight ?? null,
        target_duration_seconds: set.target_duration_seconds ?? set.duration_seconds ?? null,
        target_distance_value: set.target_distance_value ?? set.distance_value ?? null,
      })) }));
      const saved = await saveWorkout({ workoutId, userId, date, notes, exercises: snapshot, onlyExistingSets: true });
      if (saved.error) { showAlert(saved.error, { tone: 'error' }); return; }
    }
    const result = await updateWorkoutStatus({ workoutId, userId, status: 'in_progress' });
    if (result.error) { showAlert(result.error, { tone: 'error' }); return; }
    onStatusChange('in_progress');
    if (action === 'start') openExecution();
  };

  const requestActivation = async (action: 'start' | 'status') => {
    if (!userId || busy) return;
    if (lifecycleStatus === 'in_progress') { if (action === 'start') openExecution(); return; }
    setBusy(true);
    try {
      const result = await fetchOtherInProgressWorkout({ userId, workoutId });
      if (result.error) { showAlert(result.error, { tone: 'error' }); return; }
      if (result.data) { setConflict(result.data); setPendingAction(action); return; }
      await activate(action);
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (autoStart && !autoStartRequested.current) {
      autoStartRequested.current = true;
      void requestActivation('start');
    }
    // Run once when the management view opens; activation handles conflicts and loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, workoutId]);

  const changeStatus = async (nextStatus: string) => {
    if (!userId || busy || nextStatus === lifecycleStatus) return;
    if (nextStatus === 'in_progress') { await requestActivation('status'); return; }
    setBusy(true);
    try {
      const result = await updateWorkoutStatus({ workoutId, userId, status: nextStatus });
      if (result.error) showAlert(result.error, { tone: 'error' });
      else onStatusChange(nextStatus);
    } finally { setBusy(false); }
  };

  const resolveConflict = async (nextStatus: 'completed' | 'scheduled') => {
    if (!userId || !conflict || !pendingAction || busy) return;
    setBusy(true);
    try {
      const updated = await updateWorkoutStatus({ workoutId: conflict.id, userId, status: nextStatus });
      if (updated.error) { showAlert(updated.error, { tone: 'error' }); return; }
      onOtherWorkoutStatusChange?.(conflict.id, nextStatus);
      const next = await fetchOtherInProgressWorkout({ userId, workoutId });
      if (next.error) { showAlert(next.error, { tone: 'error' }); return; }
      if (next.data) { setConflict(next.data); return; }
      setConflict(null);
      setPendingAction(null);
      await activate(pendingAction);
    } finally { setBusy(false); }
  };

  const duplicate = async () => {
    if (!userId) return;
    setBusy(true);
    const builder = exercises.map((ex, index) => ({
      id: `duplicate-${ex.id}-${index}`, exercise_id: ex.exercise_id, name: ex.exercise?.name ?? '',
      target_muscle: ex.exercise?.target_muscle ?? '', exercise_type: ex.exercise?.exercise_type ?? 'strength' as const,
      track_laps: Boolean(ex.exercise?.track_laps), order: ex.order ?? index,
      sets: ex.workout_sets.map(set => ({ ...set })),
    }));
    const result = await duplicateWorkoutFromExercises({ userId, exercises: builder, date: new Date().toISOString().slice(0, 10) });
    setBusy(false);
    if (result.error || !result.data) showAlert(result.error ?? 'Could not duplicate workout.', { tone: 'error' });
    else navigate(`/workout/${result.data.id}`);
  };

  const createTemplate = async () => {
    const name = window.prompt('Name your template:');
    if (!name || !userId) return;
    setBusy(true);
    const { data, error } = await supabase.from('templates').insert({ name, source_workout_id: workoutId, created_at: new Date().toISOString(), user_id: userId }).select('id').single();
    if (error || !data) { showAlert('Could not create template.', { tone: 'error' }); setBusy(false); return; }
    const rows = exercises.map(ex => ({ template_id: data.id, exercise_id: ex.exercise_id, order: ex.order, sets: ex.workout_sets.length, reps: ex.workout_sets[0]?.target_reps ?? ex.workout_sets[0]?.reps ?? 8 }));
    const inserted = rows.length ? await supabase.from('template_exercises').insert(rows) : { error: null };
    setBusy(false);
    if (inserted.error) showAlert('Could not add exercises to template.', { tone: 'error' });
    else navigate('/templates');
  };

  const positionMoreActions = (details: HTMLDetailsElement) => {
    if (!details.open) return;
    const summary = details.querySelector('summary');
    const menu = details.querySelector<HTMLElement>('.workout-management__more-menu');
    if (!summary || !menu) return;
    const drawer = details.closest('.drawer-content');
    const lowerEdge = drawer?.getBoundingClientRect().bottom ?? window.innerHeight;
    const spaceBelow = lowerEdge - summary.getBoundingClientRect().bottom;
    setMoreActionsAbove(spaceBelow < menu.getBoundingClientRect().height + 8);
  };

  return <div className={`workout-management workout-details${fullPage ? ' workout-details--full-page' : ''}`}>
    <header className="workout-management__header">
      <label className="workout-details__date"><span>Date</span><input type="date" value={date} onChange={event => onDateChange(event.target.value)} /></label>
      <div className="workout-details__status"><label htmlFor={`workout-status-${workoutId}`}>Status</label><select id={`workout-status-${workoutId}`} aria-label="Workout status" value={lifecycleStatus} disabled={busy || !userId} onChange={event => { void changeStatus(event.target.value); }}><option value="scheduled">Scheduled</option><option value="in_progress">In Progress</option><option value="completed">Completed</option></select></div>
    </header>
    {!isCompleted && <div className="workout-management__primary"><WorkoutStartCard exercises={exercises} weightUnit={unit} busy={busy || !userId} actionLabel={busy ? 'Opening...' : lifecycleStatus === 'in_progress' || legacyInProgress ? 'Resume' : 'Start'} onStart={() => { void requestActivation('start'); }} /></div>}
    <section className="workout-details__section"><div className="workout-management__section-heading"><h2>Exercises</h2><WorkoutButton label="Edit Workout" variant="secondary" onClick={() => navigate(`/plan?importWorkout=${workoutId}`)} /></div>
      {exercises.length === 0 && <p>No exercises added yet.</p>}
      {historyError && <p className="workout-management__history-error">Previous performance unavailable.</p>}
      {exercises.map(ex => {
        const cardio = ex.exercise?.exercise_type === 'cardio';
        const previous = history[ex.exercise_id];
        const sets = [...ex.workout_sets].sort((a, b) => a.set_number - b.set_number);
        const extra = previous?.sets.filter(set => !sets.some(current => current.set_number === set.set_number)) ?? [];
        return <div className="workout-management__exercise" key={ex.id}>
          <h3>{ex.exercise?.name ?? 'Unknown exercise'}</h3>
          {previous && <p className="workout-management__history-date">Last Trained: {formatWorkoutDate(previous.date)}</p>}
          <ol>{sets.map(set => {
            const historical = previous?.sets.find(row => row.set_number === set.set_number);
            return <li key={set.id ?? set.set_number}>
              <span>{cardio ? 'Segment' : 'Set'} {set.set_number}</span>
              <span>{target(set, cardio, unit, lifecycleStatus)}</span>
              {historical && <span className="workout-management__previous">Previous: {previousResult(historical, cardio, unit)}</span>}
              {isCompleted && <span className="workout-management__recorded">{set.completed ? `Recorded: ${previousResult(set, cardio, unit)}` : 'Incomplete'}</span>}
            </li>;
          })}</ol>
          {extra.length > 0 && <details className="workout-management__extra"><summary>{extra.length} additional {extra.length === 1 ? 'set' : 'sets'} in previous workout</summary>{extra.map(set => <p key={set.set_number}>{cardio ? 'Segment' : 'Set'} {set.set_number}: {previousResult(set, cardio, unit)}</p>)}</details>}
        </div>;
      })}
    </section>
    <section className="workout-details__section workout-details__section--notes"><header className="workout-details__section-header"><h2 className="workout-details__section-title">Workout Notes</h2></header><WorkoutNotesEditor value={notes} onChange={onNotesChange} disabled={isSaving} /></section>
    <div className="workout-management__summary"><section className="workout-details__section"><h2>Sets by Muscle Group</h2><ul>{Object.entries(byMuscle).map(([muscle, count]) => <li key={muscle}>{muscle}: {count}</li>)}</ul></section><section className="workout-details__section"><h2>Sets by Exercise</h2><ul>{strength.map(ex => <li key={ex.id}>{ex.exercise?.name}: {ex.workout_sets.length}</li>)}</ul></section>{exercises.some(ex => ex.exercise?.exercise_type === 'cardio') && <section className="workout-details__section"><h2>Cardio Summary</h2><ul>{exercises.filter(ex => ex.exercise?.exercise_type === 'cardio').map(ex => <li key={ex.id}>{ex.exercise?.name}: {ex.workout_sets.length} {ex.exercise?.track_laps ? 'segments' : 'session'} · {Math.round(ex.workout_sets.reduce((sum, set) => sum + Number(set.duration_seconds ?? 0), 0) / 60)} min</li>)}</ul></section>}</div>
    <div className="workout-management__footer"><WorkoutButton label={isSaving ? 'Saving...' : 'Save Changes'} variant="secondary" onClick={() => { void onSave(); }} disabled={isSaving || busy} /><details className="workout-management__more" data-placement={moreActionsAbove ? 'above' : 'below'} onToggle={event => positionMoreActions(event.currentTarget)}><summary><MoreHorizontal size={18} aria-hidden="true" /> More actions</summary><div className="workout-management__more-menu"><button type="button" onClick={() => { void duplicate(); }} disabled={busy}>Duplicate Workout</button><button type="button" onClick={() => { void createTemplate(); }} disabled={busy}>Create Template</button><button type="button" onClick={onDelete}>Delete Workout</button></div></details></div>
    {conflict && <div className="workout-management__dialog-backdrop"><div className="workout-management__dialog" role="dialog" aria-modal="true" aria-labelledby="active-workout-conflict-title" aria-describedby="active-workout-conflict-description"><h2 id="active-workout-conflict-title">Close active Workout?</h2><p id="active-workout-conflict-description">You have a workout from {formatWorkoutDate(conflict.date)} that's in progress, what would you like to do?</p><div className="workout-management__dialog-actions"><button type="button" onClick={() => { void resolveConflict('completed'); }} disabled={busy}>Mark Completed</button><button type="button" onClick={() => { void resolveConflict('scheduled'); }} disabled={busy}>Mark Scheduled</button><button type="button" onClick={() => { setConflict(null); setPendingAction(null); }} disabled={busy} autoFocus>Cancel</button></div></div></div>}
  </div>;
}
