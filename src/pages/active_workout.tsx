import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Minus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSystemAlerts } from '../context/SystemAlertContext';
import { Workout, WorkoutExercise, WorkoutSet } from '../types/workout';
import { getAccountSettings } from '../services/accountService';
import { deleteWorkoutSet, fetchWorkoutById, insertWorkoutSet, renumberWorkoutSets, updateWorkoutNotes, updateWorkoutSetCompletion, updateWorkoutSetPerformance, updateWorkoutStatus } from '../services/workoutService';
import { getDefaultDistanceUnit, getWeightUnitLabel } from '../utils/unitPreferences';
import { WorkoutNotesEditor } from '../components/WorkoutNotesEditor';
import { WorkoutProgressBanner } from '../components/WorkoutProgressBanner';
import '../styles/workout.css';

function readSkippedSets(key: string): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    return Array.isArray(saved.skippedSetIds) ? saved.skippedSetIds.filter((id: unknown) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

interface ActiveWorkoutViewProps {
  workoutId: string;
  embedded?: boolean;
  onLeave?: () => void;
  onClose?: () => void;
  onFinished?: (workout: Workout) => void;
}

export function ActiveWorkoutView({ workoutId: id, embedded = false, onLeave, onClose, onFinished }: ActiveWorkoutViewProps) {
  const navigate = useNavigate();
  const { user, userId, loading: authLoading } = useAuth();
  const { showAlert } = useSystemAlerts();
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [completingSetId, setCompletingSetId] = useState<string | null>(null);
  const progressStorageKey = `workout-progress:${userId ?? 'guest'}:${id}`;
  const [skippedSetIds, setSkippedSetIds] = useState(() => readSkippedSets(progressStorageKey));
  const queues = useRef<Map<string, Promise<unknown>>>(new Map());
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  const settings = user ? getAccountSettings(user) : null;
  const weightUnit = getWeightUnitLabel(settings?.weightSystem ?? 'imperial');
  const distanceUnit = getDefaultDistanceUnit(settings?.distanceSystem ?? 'imperial');

  useEffect(() => setSkippedSetIds(readSkippedSets(progressStorageKey)), [progressStorageKey]);

  const changeSkippedSets = (ids: string[]) => {
    setSkippedSetIds(ids);
    try {
      const saved = JSON.parse(window.localStorage.getItem(progressStorageKey) ?? '{}');
      window.localStorage.setItem(progressStorageKey, JSON.stringify({ ...saved, skippedSetIds: ids }));
    } catch { /* Storage can be unavailable. */ }
  };

  useEffect(() => {
    if (authLoading || !id || !userId) return;
    let cancelled = false;
    (async () => {
      const result = await fetchWorkoutById({ workoutId: id, userId });
      if (cancelled) return;
      if (!result.data || result.error) { setLoading(false); return; }
      if (result.data.status !== 'in_progress') {
        if (onLeaveRef.current) onLeaveRef.current(); else navigate(`/workout/${id}`, { replace: true });
        return;
      }
      setWorkout(result.data);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [authLoading, id, userId, navigate]);

  const exercises = useMemo(() => [...(workout?.workout_exercises ?? [])].sort((a,b) => a.order - b.order), [workout]);
  const total = exercises.reduce((sum, ex) => sum + ex.workout_sets.length, 0);
  const done = exercises.reduce((sum, ex) => sum + ex.workout_sets.filter(set => set.completed).length, 0);

  const patchSet = (exerciseId: string, setId: string, changes: Partial<WorkoutSet>) => {
    setWorkout(prev => prev ? { ...prev, workout_exercises: prev.workout_exercises.map(ex => ex.id === exerciseId ? { ...ex, workout_sets: ex.workout_sets.map(set => set.id === setId ? { ...set, ...changes } : set) } : ex) } : prev);
  };
  const enqueue = (key: string, action: () => Promise<unknown>) => {
    const prior = queues.current.get(key) ?? Promise.resolve();
    const next = prior.catch(() => {}).then(action);
    queues.current.set(key, next);
    void next.finally(() => { if (queues.current.get(key) === next) queues.current.delete(key); });
    return next;
  };
  const editSet = (exerciseId: string, set: WorkoutSet, changes: Partial<WorkoutSet>) => {
    if (!set.id) return;
    patchSet(exerciseId, set.id, changes);
    void enqueue(set.id, async () => {
      const result = await updateWorkoutSetPerformance(set.id!, changes);
      if (result.error) showAlert(result.error, { tone: 'error', replaceKey: `set-${set.id}` });
    });
  };
  const completeSet = async (ex: WorkoutExercise, set: WorkoutSet) => {
    if (!set.id || completingSetId) return;
    setCompletingSetId(set.id);
    try {
      await enqueue(set.id, async () => {
        const completed = !set.completed;
        const result = await updateWorkoutSetCompletion({ setId: set.id!, completed });
        if (result.error) showAlert(result.error, { tone: 'error' });
        else {
          patchSet(ex.id, set.id!, { completed });
          if (skippedSetIds.includes(set.id!)) changeSkippedSets(skippedSetIds.filter(id => id !== set.id));
          if (!completed) setSelectedSetId(set.id!);
        }
      });
    } finally {
      setCompletingSetId(null);
    }
  };
  const addSet = async (ex: WorkoutExercise) => {
    setBusy(true);
    const last = [...ex.workout_sets].sort((a,b) => b.set_number - a.set_number)[0];
    const isCardio = ex.exercise?.exercise_type === 'cardio';
    const result = await insertWorkoutSet({ workoutExerciseId: ex.id, setNumber: (last?.set_number ?? 0) + 1,
      reps: isCardio ? null : last?.reps ?? null, weight: isCardio ? null : last?.weight ?? null,
      durationSeconds: isCardio ? last?.duration_seconds ?? null : null,
      distanceValue: isCardio ? last?.distance_value ?? null : null,
      distanceUnit: isCardio ? last?.distance_unit ?? ex.exercise?.default_distance_unit ?? distanceUnit : null });
    setBusy(false);
    if (result.error || !result.data) { showAlert(result.error ?? 'Could not add set.', { tone: 'error' }); return; }
    setWorkout(prev => prev ? { ...prev, workout_exercises: prev.workout_exercises.map(item => item.id === ex.id ? { ...item, workout_sets: [...item.workout_sets, result.data!] } : item) } : prev);
  };
  const removeSet = async (ex: WorkoutExercise, set: WorkoutSet) => {
    if (!set.id) return;
    setBusy(true);
    await queues.current.get(set.id);
    const result = await deleteWorkoutSet({ setId: set.id });
    if (result.error) { setBusy(false); showAlert(result.error, { tone: 'error' }); return; }
    const remaining = ex.workout_sets.filter(row => row.id !== set.id);
    const renumbered = await renumberWorkoutSets(remaining);
    if (renumbered.error) showAlert(renumbered.error, { tone: 'error' });
    setWorkout(prev => prev ? { ...prev, workout_exercises: prev.workout_exercises.map(item => item.id === ex.id ? { ...item, workout_sets: [...item.workout_sets.filter(row => row.id !== set.id)]
      .sort((a, b) => a.set_number - b.set_number)
      .map((row, index) => ({ ...row, set_number: renumbered.error ? row.set_number : index + 1 })) } : item) } : prev);
    if (selectedSetId === set.id) setSelectedSetId(null);
    if (skippedSetIds.includes(set.id)) changeSkippedSets(skippedSetIds.filter(rowId => rowId !== set.id));
    setBusy(false);
  };
  const finish = async () => {
    if (!workout || !userId || busy) return;
    if (done < total && !window.confirm(`${total - done} ${total - done === 1 ? 'set is' : 'sets are'} incomplete. Finish workout anyway?`)) return;
    setBusy(true);
    await Promise.all(Array.from(queues.current.values()));
    const result = await updateWorkoutStatus({ workoutId: workout.id, userId, status: 'completed' });
    setBusy(false);
    if (result.error) { showAlert(result.error, { tone: 'error' }); return; }
    showAlert('Workout completed!', { tone: 'success' });
    if (onFinished) onFinished({ ...workout, status: 'completed' });
    else navigate(`/workout/${workout.id}`, { replace: true });
  };

  const leave = async () => {
    await Promise.all(Array.from(queues.current.values()));
    if (onLeave) onLeave(); else navigate(`/workout/${id}`);
  };

  const close = async () => {
    await Promise.all(Array.from(queues.current.values()));
    if (onClose) onClose(); else if (onLeave) onLeave(); else navigate(`/workout/${id}`);
  };

  const viewClassName = `workout-details-page active-workout color-context color-context--raised color-context--no-surface${embedded ? ' active-workout--embedded' : ''}`;
  const header = embedded ? <header className="active-workout__header">
    <button type="button" className="active-workout__back" aria-label="Back to workout details" onClick={() => { void leave(); }}><ArrowLeft size={20} aria-hidden="true" /></button>
    <button type="button" className="active-workout__close" aria-label="Close workout" onClick={() => { void close(); }}><X size={20} aria-hidden="true" /></button>
  </header> : null;

  if (loading) return <div className={viewClassName}>{header}<p>Loading workout...</p></div>;
  if (!workout) return <div className={viewClassName}>{header}<p>Workout not found.</p></div>;
  const setEntries = exercises.flatMap(exercise => [...exercise.workout_sets]
    .sort((a, b) => a.set_number - b.set_number)
    .map(set => ({ exercise, set })));
  const eligible = setEntries.filter(({ set }) => !set.completed && (!set.id || !skippedSetIds.includes(set.id)));
  const activeSet = eligible.find(({ set }) => set.id === selectedSetId) ?? eligible[0] ?? null;
  const selectSet = (set: WorkoutSet) => {
    if (!set.id || set.completed) return;
    if (skippedSetIds.includes(set.id)) changeSkippedSets(skippedSetIds.filter(id => id !== set.id));
    setSelectedSetId(set.id);
  };
  const skipSet = () => {
    if (!activeSet?.set.id) return;
    changeSkippedSets([...skippedSetIds, activeSet.set.id]);
    setSelectedSetId(null);
  };

  return <div className={viewClassName}>
    {header}
    <WorkoutProgressBanner
      exercises={exercises} active completed={false} current={activeSet} skippedSetIds={skippedSetIds}
      weightUnit={weightUnit} busy={busy || completingSetId !== null}
      showMarkAllComplete={false} finishInBanner={false} progressCountsSkipped={false} completeActionLabel="Complete Set"
      onStart={() => {}} onSetComplete={() => { if (activeSet) void completeSet(activeSet.exercise, activeSet.set); }}
      onSkipSet={skipSet} onMarkAllComplete={() => {}} onFinish={() => {}}
    />
    <section className="active-workout__exercise-list" aria-label="Exercises">
      {exercises.length === 0 && <p>No exercises in this workout.</p>}
      {exercises.map(exercise => {
        const cardio = exercise.exercise?.exercise_type === 'cardio';
        const sets = [...exercise.workout_sets].sort((a, b) => a.set_number - b.set_number);
        return <article className="active-workout__exercise" key={exercise.id}>
          <header className="active-workout__exercise-heading">
            <div className="active-workout__identity"><h2>{exercise.exercise?.name ?? 'Unknown exercise'}</h2>{exercise.exercise?.target_muscle && <span>{exercise.exercise.target_muscle}</span>}</div>
            <span className="active-workout__exercise-count">{sets.filter(set => set.completed).length} / {sets.length} {cardio ? 'segments' : 'sets'}</span>
          </header>
          <div className="active-workout__table">
            {sets.map(set => {
              const active = set.id != null && set.id === activeSet?.set.id;
              const skipped = set.id != null && skippedSetIds.includes(set.id);
              return <div className={`active-workout__set${active ? ' active-workout__set--current' : ''}${skipped ? ' active-workout__set--skipped' : ''}`} key={set.id ?? set.set_number} aria-current={active ? 'step' : undefined}>
                <button type="button" className="active-workout__set-completion" aria-label={`${set.completed ? 'Mark incomplete' : 'Mark completed'} ${cardio ? 'segment' : 'set'} ${set.set_number}`} aria-pressed={Boolean(set.completed)} disabled={!set.id || completingSetId !== null || busy} onClick={() => { void completeSet(exercise, set); }}><span className="active-workout__completion-indicator">{set.completed && <Check size={13} aria-hidden="true" />}</span></button>
                <span className="active-workout__set-number">Set {set.set_number}:</span>
                <div className="active-workout__inputs" onFocusCapture={() => selectSet(set)}>{cardio ? <><label><input aria-label={`Segment ${set.set_number} minutes`} type="number" min="0" inputMode="decimal" value={set.duration_seconds == null ? '' : set.duration_seconds / 60} onChange={event => editSet(exercise.id, set, { duration_seconds: event.target.value === '' ? null : Number(event.target.value) * 60 })} /><small>min</small></label><label><input aria-label={`Segment ${set.set_number} distance`} type="number" min="0" step="any" inputMode="decimal" value={set.distance_value ?? ''} onChange={event => editSet(exercise.id, set, { distance_value: event.target.value === '' ? null : Number(event.target.value) })} /><small>{set.distance_unit ?? exercise.exercise?.default_distance_unit ?? distanceUnit}</small></label></> : <><label><input aria-label={`Set ${set.set_number} reps`} type="number" min="0" inputMode="numeric" value={set.reps ?? ''} onChange={event => editSet(exercise.id, set, { reps: event.target.value === '' ? null : Number(event.target.value) })} /><small>REPS</small></label><label><input aria-label={`Set ${set.set_number} weight`} type="number" min="0" step="any" inputMode="decimal" value={set.weight ?? ''} onChange={event => editSet(exercise.id, set, { weight: event.target.value === '' ? null : Number(event.target.value) })} /><small>{weightUnit}</small></label></>}</div>
                {skipped && <span className="active-workout__skipped-label">Skipped</span>}
                <button type="button" className="active-workout__remove" aria-label={`Remove ${cardio ? 'segment' : 'set'} ${set.set_number}`} onClick={() => { void removeSet(exercise, set); }} disabled={!set.id || busy || completingSetId === set.id}><Minus size={12} aria-hidden="true" /></button>
              </div>;
            })}
          </div>
          <button type="button" className="active-workout__add-set" onClick={() => { void addSet(exercise); }} disabled={busy || completingSetId !== null}>{cardio ? 'Add segment' : 'Add set'}</button>
        </article>;
      })}
    </section>
    <details className="active-workout__notes"><summary>Workout notes{workout.notes ? ' · added' : ''}</summary><WorkoutNotesEditor value={workout.notes} onChange={notes => { setWorkout(prev => prev ? { ...prev, notes } : prev); if (userId) void enqueue('notes', async () => { const result = await updateWorkoutNotes(workout.id, userId, notes); if (result.error) showAlert(result.error, { tone: 'error' }); }); }} /></details>
    <footer className="active-workout__footer"><button type="button" onClick={() => { void leave(); }}>Pause Workout</button><button type="button" className="active-workout__finish" onClick={() => { void finish(); }} disabled={busy || completingSetId !== null}>Finish Workout</button></footer>
  </div>;
}

export default function ActiveWorkout() {
  const { id } = useParams();
  return id ? <ActiveWorkoutView workoutId={id} /> : <p>Workout not found.</p>;
}
