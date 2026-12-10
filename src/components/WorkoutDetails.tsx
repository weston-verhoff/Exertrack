import { useNavigate } from 'react-router-dom';
import '../styles/metric-fields.css';
import { WorkoutButton } from './WorkoutButton';
import { WorkoutProgressBanner } from './WorkoutProgressBanner';
import { WorkoutNotesEditor } from './WorkoutNotesEditor';
import { supabase } from '../supabase/client'
import { WorkoutExercise, WorkoutSet } from '../types/workout';
import { useAuth } from '../context/AuthContext';
import { useEffect, useState, type CSSProperties } from 'react'
import {
	deleteWorkoutSet,
  duplicateWorkoutFromExercises,
  updateWorkoutStatus,
	updateWorkoutSetCompletion,
	insertWorkoutSet,
} from '../services/workoutService';
import { BuilderExerciseConfig } from '../types/workoutBuilder';
import { getAccountSettings } from '../services/accountService';
import { getDefaultDistanceUnit, getWeightUnitLabel } from '../utils/unitPreferences';
import { useSystemAlerts } from '../context/SystemAlertContext';
import {
  BarChart3,
  Brain,
  CalendarCheck,
  CheckCircle2,
  Copy,
  Dumbbell,
  Minus,
  PackagePlus,
  Pencil,
  Save,
  Timer,
  Trash2,
} from 'lucide-react';

interface Props {
  workoutId: string;
  date: string;
  status?: string;
  notes?: string | null;
  exercises: WorkoutExercise[];
  onDateChange: (date: string) => void;
  onNotesChange?: (notes: string) => void;
  onSave: (options?: WorkoutSaveOptions) => Promise<boolean>;
  isSaving?: boolean;
  statusMessage?: string | null;
  errorMessage?: string | null;
	onStatusChange: (status: string) => void;
	onExercisesChange: (exercises: WorkoutExercise[]) => void;
	onPersistedExercisesChange?: (exercises: WorkoutExercise[]) => void;
	onDelete: () => void;
	onClose?: () => void;
	fullPage?: boolean;
}

function readProgressState(key: string): { active: boolean; skippedSetIds: string[] } {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    return {
      active: saved.active === true,
      skippedSetIds: Array.isArray(saved.skippedSetIds)
        ? saved.skippedSetIds.filter((id: unknown) => typeof id === 'string')
        : [],
    };
  } catch {
    return { active: false, skippedSetIds: [] };
  }
}

type NumericInputProps = {
  value: number;
  onChange: (value: number) => void;
	style?: CSSProperties;
};

function NumericInput({ value, onChange, style }: NumericInputProps) {
  const [displayValue, setDisplayValue] = useState<string>(String(value));

  useEffect(() => {
    if (displayValue === '' && value === 0) return;
    const next = String(value);
    if (displayValue !== next) {
      setDisplayValue(next);
    }
  }, [displayValue, value]);

  return (
    <input
      className="workout-details__numeric-input metric-field__control"
      type="text"
      inputMode="decimal"
      value={displayValue}
      onChange={e => {
        const value = e.target.value;
        setDisplayValue(value);
        const numeric = value === '' ? 0 : Number(value);
        onChange(Number.isNaN(numeric) ? 0 : numeric);
      }}
      style={style}
    />
  );
}

export function WorkoutDetails({
  workoutId,
  date,
  status,
  notes,
  exercises,
  onDateChange,
  onNotesChange,
  onSave,
  isSaving,
  statusMessage,
  errorMessage,
	onStatusChange,
	onExercisesChange,
	onPersistedExercisesChange,
	onDelete,
	onClose,
	fullPage = false,
}: Props) {
  const navigate = useNavigate();
	const { showAlert } = useSystemAlerts();
	const { user, userId, loading: authLoading } = useAuth();
	const accountSettings = user ? getAccountSettings(user) : null;
	const fallbackDistanceUnit = getDefaultDistanceUnit(
		accountSettings?.distanceSystem ?? 'imperial'
	);
	const weightUnitLabel = getWeightUnitLabel(
		accountSettings?.weightSystem ?? 'imperial'
	);
	const [isDuplicating, setIsDuplicating] = useState(false);
  const [duplicateMessage, setDuplicateMessage] = useState<string | null>(null);
	const [removingSetId, setRemovingSetId] = useState<string | null>(null);
	const [addingSetId, setAddingSetId] = useState<string | null>(null);
	const [updatingCompletionSetId, setUpdatingCompletionSetId] = useState<string | null>(null);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const [isCompleting, setIsCompleting] = useState(false);
	const toBuilderExercises = (items: WorkoutExercise[]): BuilderExerciseConfig[] =>
    items.map((we, index) => ({
      id: `dup-${we.id}-${index}`,
      exercise_id: we.exercise?.id ?? we.exercise_id,
      name: we.exercise?.name ?? '',
      target_muscle: we.exercise?.target_muscle ?? '',
      exercise_type: we.exercise?.exercise_type ?? 'strength',
      track_laps: Boolean(we.exercise?.track_laps),
      order: we.order ?? index,
      sets: we.workout_sets.map(set => ({
        set_number: set.set_number,
        reps: set.reps,
        weight: set.weight,
        intensity_type: set.intensity_type,
        notes: set.notes,
        duration_seconds: set.duration_seconds,
        distance_value: set.distance_value,
        distance_unit: set.distance_unit,
        calories: set.calories,
        average_heart_rate: set.average_heart_rate,
        resistance: set.resistance,
        incline: set.incline,
      })),
    }));

  const progressStorageKey = `workout-progress:${userId ?? 'guest'}:${workoutId}`;
  const [progressState, setProgressState] = useState(() => readProgressState(progressStorageKey));
  useEffect(() => setProgressState(readProgressState(progressStorageKey)), [progressStorageKey]);
  const changeProgress = (next: { active: boolean; skippedSetIds: string[] }) => {
    setProgressState(next);
    try { window.localStorage.setItem(progressStorageKey, JSON.stringify(next)); } catch { /* Storage can be unavailable. */ }
  };

  const pendingSets = [...exercises]
    .sort((a, b) => a.order - b.order)
    .flatMap(exercise => [...exercise.workout_sets]
      .sort((a, b) => a.set_number - b.set_number)
      .filter(set => !set.completed)
      .filter(set => !set.id || !progressState.skippedSetIds.includes(set.id))
      .map(set => ({ exercise, set })));
  const nextSet = pendingSets[0] ?? null;
  const completionBusy = updatingCompletionSetId !== null;

  const completeSets = async (sets: WorkoutSet[]) => {
    if (authLoading || !userId || completionBusy || sets.some(set => !set.id)) return;
    setUpdatingCompletionSetId(sets[0]?.id ?? 'all');
    const completedIds = new Set<string>();
    try {
      for (const set of sets) {
        const { error } = await updateWorkoutSetCompletion({ setId: set.id!, completed: true });
        if (error) throw new Error(String(error));
        completedIds.add(set.id!);
      }
    } catch (error) {
      console.error(error);
      showAlert('Failed to complete all selected sets. Please try again.', { tone: 'error' });
    } finally {
      if (completedIds.size > 0) {
        const updated = exercises.map(exercise => ({
          ...exercise,
          workout_sets: exercise.workout_sets.map(set =>
            set.id && completedIds.has(set.id) ? { ...set, completed: true } : set),
        }));
        onExercisesChange(updated);
        onPersistedExercisesChange?.(updated);
        if (progressState.skippedSetIds.some(id => completedIds.has(id))) {
          changeProgress({ ...progressState, skippedSetIds: progressState.skippedSetIds.filter(id => !completedIds.has(id)) });
        }
      }
      setUpdatingCompletionSetId(null);
    }
  };

  const completeWorkout = async () => {
    if (authLoading || !userId || isCompleting) return;
    setIsCompleting(true);
    try {
      const saved = await onSave({ announceSuccess: false });
      if (!saved) return;

      const { error } = await updateWorkoutStatus({ workoutId, userId, status: 'completed' });
      if (error) {
        console.error(error);
        showAlert('Workout changes were saved, but the workout could not be marked completed.', { tone: 'error' });
        return;
      }

      onStatusChange('completed');
      changeProgress({ ...progressState, active: false });
      showAlert('Workout completed!', { tone: 'success' });
      if (!fullPage) onClose?.();
    } finally {
      setIsCompleting(false);
    }
  };

  /* ------------------ Derived Data ------------------ */
	const getNextSetNumber = (sets: WorkoutSet[]) =>
			sets.length > 0 ? Math.max(...sets.map(set => set.set_number)) + 1 : 1;
	const renumberSets = (sets: WorkoutSet[]) =>
		sets.map((set, index) => ({
			...set,
			set_number: index + 1,
	}));


  const strengthExercises = exercises.filter(
    we => we.exercise?.exercise_type === 'strength'
  );
  const cardioExercises = exercises.filter(
    we => we.exercise?.exercise_type === 'cardio'
  );

  const setsByExercise = strengthExercises.map(we => {
    return {
      name: we.exercise?.name ?? 'Unknown',
      sets: we.workout_sets.length,
    };
  });

  const setsByMuscle: Record<string, number> = {};
  strengthExercises.forEach(we => {
    const muscle = we.exercise?.target_muscle ?? 'Unknown';
    setsByMuscle[muscle] = (setsByMuscle[muscle] || 0) + we.workout_sets.length;
  });

  const cardioSummary = cardioExercises.map(we => {
    const durationSeconds = we.workout_sets.reduce(
      (sum, set) => sum + Number(set.duration_seconds ?? 0),
      0
    );

    return {
      name: we.exercise?.name ?? 'Unknown',
      muscle: we.exercise?.target_muscle ?? 'Unknown',
      minutes: Math.round(durationSeconds / 60),
    };
  });

  /* ------------------ Render ------------------ */

  return (
    <div className={`workout-details${fullPage ? ' workout-details--full-page' : ''}`}>
      <WorkoutProgressBanner
        exercises={exercises}
        active={progressState.active}
        completed={status === 'completed'}
        current={nextSet}
        skippedSetIds={progressState.skippedSetIds}
        weightUnit={weightUnitLabel}
        busy={Boolean(isSaving || isCompleting || completionBusy || addingSetId || removingSetId || authLoading || !userId)}
        onStart={() => changeProgress({ ...progressState, active: true })}
        onSkipSet={() => {
          if (nextSet?.set.id) changeProgress({ ...progressState, skippedSetIds: [...progressState.skippedSetIds, nextSet.set.id] });
        }}
        onSetComplete={() => { if (nextSet) void completeSets([nextSet.set]); }}
        onMarkAllComplete={() => {
          if (!nextSet) return;
          void completeSets(nextSet.exercise.workout_sets.filter(set => !set.completed && (!set.id || !progressState.skippedSetIds.includes(set.id))));
        }}
        onFinish={() => { void completeWorkout(); }}
      />
      <header className="workout-details__header">
      <label className="workout-details__date">
        <span>Date</span>
        <input
          type="date"
          value={date}
          onChange={e => onDateChange(e.target.value)}
        />
      </label>

      <div className="workout-details__status">
        <span>Status</span>
        <strong>{progressState.active && status !== 'completed' ? 'in progress' : status ?? 'completed'}</strong>
      </div>
      </header>

      <section className="workout-details__section workout-details__section--exercises">
        <header className="workout-details__section-header">
          <h2 className="workout-details__section-title">
            <Dumbbell aria-hidden="true" size={24} /> Exercises
          </h2>
          <div className="workout-details__save">
            <WorkoutButton
              label={isSaving ? 'Saving...' : 'Save Changes'}
              icon={<Save size={18} />}
              variant="primary"
              onClick={() => { void onSave(); }}
              disabled={isSaving || isCompleting}
              data-testid="save-workout"
            />
          </div>
        </header>

      {exercises.map(we => {
        const isCardio = we.exercise?.exercise_type === 'cardio';
        const tracksLaps = isCardio && Boolean(we.exercise?.track_laps);

        return (
		<div key={we.id} className="exercise-item">
          <strong>{we.exercise?.name ?? 'Unknown'}</strong>
					{(!isCardio || tracksLaps) && (
					<WorkoutButton
					  label={addingSetId === we.id ? 'Adding...' : isCardio ? 'Add Segment' : 'Add Set'}
					  icon=""
					  variant="secondary"
					  onClick={async () => {
					    if (authLoading || !userId) return;
					    const nextSetNumber = getNextSetNumber(we.workout_sets);
            const lastSet = [...we.workout_sets].sort((a, b) => b.set_number - a.set_number)[0];
					    setAddingSetId(we.id);
					    const { data, error } = await insertWorkoutSet({
					      workoutExerciseId: we.id,
					      setNumber: nextSetNumber,
					      reps: isCardio ? null : lastSet?.reps ?? 8,
					      weight: isCardio ? null : lastSet?.weight ?? 0,
					      durationSeconds: isCardio ? lastSet?.duration_seconds ?? 1800 : null,
            distanceValue: isCardio ? lastSet?.distance_value ?? null : null,
					      distanceUnit: isCardio
					        ? lastSet?.distance_unit ??
					          we.exercise?.default_distance_unit ??
					          fallbackDistanceUnit
					        : null,
					      intensityType: 'normal',
					    });

					    if (error || !data) {
					      console.error(error);
					      showAlert('Failed to add set.', { tone: 'error' });
					      setAddingSetId(null);
					      return;
					    }

					    onExercisesChange(
					      exercises.map(ex =>
					        ex.id !== we.id
					          ? ex
					          : {
					              ...ex,
					              workout_sets: [...ex.workout_sets, data],
					            }
					      )
					    );
					    setAddingSetId(null);
					  }}
					  disabled={addingSetId === we.id}
					/>
					)}


          <ul>
						{[...we.workout_sets]
							.sort((a, b) => a.set_number - b.set_number)
							.map(set => (
								<li
								  key={set.id ?? `${we.id}-${set.set_number}`}
								  className={set.completed ? 'exercise-set-row exercise-set-row--completed' : progressState.skippedSetIds.includes(set.id ?? '') ? 'exercise-set-row exercise-set-row--skipped' : 'exercise-set-row'}
								>
								<button
								  type="button"
								  className="exercise-set-completion"
								  aria-label={`${set.completed ? 'Mark incomplete' : 'Mark completed'} ${isCardio ? 'segment' : 'set'} ${set.set_number}`}
								  aria-pressed={Boolean(set.completed)}
								  title={set.completed ? 'Mark incomplete' : 'Mark completed'}
								  disabled={!set.id || updatingCompletionSetId !== null}
								  onClick={async () => {
								    if (!set.id || authLoading || !userId) return;
								    const completed = !set.completed;
								    setUpdatingCompletionSetId(set.id);
								    const { error } = await updateWorkoutSetCompletion({
								      setId: set.id,
								      completed,
								    });

								    if (error) {
								      console.error(error);
								      showAlert(`Failed to mark ${isCardio ? 'segment' : 'set'} ${completed ? 'completed' : 'incomplete'}.`, { tone: 'error' });
								      setUpdatingCompletionSetId(null);
								      return;
								    }

								    const updatedExercises = exercises.map(ex =>
								        ex.id !== we.id
								          ? ex
								          : {
								              ...ex,
								              workout_sets: ex.workout_sets.map(s =>
								                s.id === set.id ? { ...s, completed } : s
								              ),
								            }
								      );
								    onExercisesChange(updatedExercises);
								    onPersistedExercisesChange?.(updatedExercises);
								    if (completed && progressState.skippedSetIds.includes(set.id)) {
								      changeProgress({ ...progressState, skippedSetIds: progressState.skippedSetIds.filter(id => id !== set.id) });
								    }
								    setUpdatingCompletionSetId(null);
								  }}
								>
								  {set.completed ? '✓' : ''}
								</button>
								{set.id && progressState.skippedSetIds.includes(set.id) && !set.completed && (
								  <button type="button" className="exercise-set-restore" disabled={completionBusy}
								    aria-label={`Restore ${isCardio ? 'segment' : 'set'} ${set.set_number}`}
								    onClick={() => changeProgress({ ...progressState, skippedSetIds: progressState.skippedSetIds.filter(id => id !== set.id) })}>
								    Skipped · Restore
								  </button>
								)}
				{isCardio ? <>
				{tracksLaps && <span>Segment {set.set_number}:</span>}
				<label className="metric-field">
				  <NumericInput value={Math.round((set.duration_seconds ?? 0) / 60)} onChange={value => onExercisesChange(exercises.map(ex => ex.id !== we.id ? ex : ({ ...ex, workout_sets: ex.workout_sets.map(s => s.set_number === set.set_number ? { ...s, duration_seconds: Math.max(0, value) * 60 } : s) })))} style={{ width: 60 }} />
				  <span className="metric-field__label">MIN</span>
				</label>
				<label className="metric-field">
				  <NumericInput value={set.distance_value ?? 0} onChange={value => onExercisesChange(exercises.map(ex => ex.id !== we.id ? ex : ({ ...ex, workout_sets: ex.workout_sets.map(s => s.set_number === set.set_number ? { ...s, distance_value: Math.max(0, value) } : s) })))} style={{ width: 70 }} />
				  <span className="metric-field__label">
				    DIST ({(set.distance_unit ?? we.exercise?.default_distance_unit ?? fallbackDistanceUnit).toUpperCase()})
				  </span>
				</label>
				</> : <>
                <span>Set {set.set_number}:</span>
								<label className="metric-field">
								<NumericInput
                  value={set.reps ?? 0}
                  onChange={value => {
                    onExercisesChange(
                      exercises.map(ex =>
                        ex.id !== we.id
                          ? ex
                          : {
                              ...ex,
                              workout_sets: ex.workout_sets.map(s =>
                                s.set_number === set.set_number
                                  ? { ...s, reps: value }
                                  : s
                              ),
                            }
                      )
                    );
                  }}
                  style={{ width: 60 }}
                />
								<span className="metric-field__label">REPS</span>
								</label>
								<label className="metric-field">
								<NumericInput
                  value={set.weight ?? 0}
                  onChange={value => {
                    onExercisesChange(
                      exercises.map(ex =>
                        ex.id !== we.id
                          ? ex
                          : {
                              ...ex,
                              workout_sets: ex.workout_sets.map(s =>
                                s.set_number === set.set_number
                                  ? { ...s, weight: value }
                                  : s
                              ),
                            }
                      )
                    );
                  }}
                  style={{ width: 70 }}
                />
								<span className="metric-field__label">{weightUnitLabel}</span>
								</label>
				</>}
								{(!isCardio || tracksLaps) && (
									<button
									  type="button"
									  onClick={async () => {
									    const setId = set.id;
									    setRemovingSetId(setId ?? `${we.id}-${set.set_number}`);
									    if (setId) {
									      const { error } = await deleteWorkoutSet({ setId });
									      if (error) {
									        console.error(error);
									        showAlert('Failed to remove set.', { tone: 'error' });
									        setRemovingSetId(null);
									        return;
									      }
									    }

									    onExercisesChange(
									      exercises.map(ex =>
									        ex.id !== we.id
									          ? ex
									          : {
									              ...ex,
									              workout_sets: renumberSets(
									                ex.workout_sets.filter(s =>
									                  setId
									                    ? s.id !== setId
									                    : s.set_number !== set.set_number
									                )
									              ),
									            }
									      )
									    );
									    setRemovingSetId(null);
									  }}
									  disabled={
									    removingSetId ===
									    (set.id ?? `${we.id}-${set.set_number}`)
									  }
									  aria-label={`Remove ${isCardio ? 'segment' : 'set'} ${set.set_number}`}
									  title={`Remove ${isCardio ? 'segment' : 'set'}`}
									  style={{
									    marginLeft: 'auto',
									    width: 18,
									    height: 18,
									    borderRadius: '50%',
									    border: 'none',
									    backgroundColor: 'var(--color-interactive-danger)',
									    color: 'var(--color-on-interactive-danger)',
									    fontSize: 12,
									    display: 'inline-grid',
									    placeItems: 'center',
									    padding: 0,
									    cursor: 'pointer',
									  }}
									>
									  <Minus aria-hidden="true" size={12} />
									</button>
								)}
	              </li>
	            ))}
	          </ul>
	        </div>
	        );
	      })}

				{statusMessage && (
        <p style={{ marginTop: '0.5rem', color: 'inherit' }}>
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p style={{ marginTop: '0.5rem', color: 'var(--color-on-inverse-danger)' }}>
          {errorMessage}
        </p>
      )}
		</section>

			{duplicateMessage && (
        <p className="workout-details__message" style={{ marginTop: '0.5rem', color: 'inherit' }}>
          {duplicateMessage}
        </p>
      )}
      {duplicateError && (
        <p className="workout-details__message" style={{ marginTop: '0.5rem', color: 'var(--color-on-inverse-danger)' }}>
          {duplicateError}
        </p>
      )}

      <section className="workout-details__section workout-details__section--notes">
        <header className="workout-details__section-header">
          <h2 className="workout-details__section-title">
            <Pencil aria-hidden="true" size={24} /> Workout Notes
          </h2>
        </header>
        <WorkoutNotesEditor value={notes} onChange={onNotesChange} disabled={isSaving} />
      </section>

        <div className="workout-details__summaries">
        {strengthExercises.length > 0 && (
        <section className="workout-details__section">
        <header className="workout-details__section-header">
          <h2 className="workout-details__section-title">
            <Brain aria-hidden="true" size={24} /> Sets by Muscle Group
          </h2>
        </header>
	      <ul>
	        {Object.entries(setsByMuscle).map(([muscle, sets]) => (
	          <li key={muscle}>
	            {muscle}: {sets} {sets === 1 ? 'set' : 'sets'}
	          </li>
	        ))}
	      </ul>
        </section>
        )}

        {strengthExercises.length > 0 && (
        <section className="workout-details__section">
        <header className="workout-details__section-header">
          <h2 className="workout-details__section-title">
            <BarChart3 aria-hidden="true" size={24} /> Sets by Exercise
          </h2>
        </header>
	      <ul>
	        {setsByExercise.map((exercise, i) => (
	          <li key={i}>
	            {exercise.name}: {exercise.sets} {exercise.sets === 1 ? 'set' : 'sets'}
	          </li>
	        ))}
	      </ul>
        </section>
        )}

        {cardioExercises.length > 0 && (
        <section className="workout-details__section">
        <header className="workout-details__section-header">
          <h2 className="workout-details__section-title">
            <Timer aria-hidden="true" size={24} /> Cardio Summary
          </h2>
        </header>
	      <ul>
	        {cardioSummary.map((entry, index) => (
	          <li key={`${entry.name}-${index}`}>
	            {entry.name}: {entry.muscle} → {entry.minutes}{' '}
              {entry.minutes === 1 ? 'minute' : 'minutes'}
	          </li>
	        ))}
	      </ul>
        </section>
        )}
        </div>

	      <div className="workout-details__actions">
				{status !== 'completed' && (
					<WorkoutButton
						label={isCompleting ? 'Completing...' : 'Finish Workout'}
						icon={<CheckCircle2 size={18} />}
						variant="secondary"
						intent="positive"
						onClick={() => { void completeWorkout(); }}
						disabled={isSaving || isCompleting || authLoading || !userId}
					/>
				)}
				{status !== 'scheduled' && (
					<>
					<WorkoutButton
						  label="Move to Scheduled"
						  icon={<CalendarCheck size={18} />}
						  variant="secondary"
						  onClick={async () => {
              if (authLoading || !userId) return;
							const { error } = await updateWorkoutStatus({
                workoutId,
                userId,
                status: 'scheduled',
              });

							if (error) {
								console.error(error);
								showAlert('Failed to mark workout as scheduled.', { tone: 'error' });
								return;
							}

							// ✅ Update UI immediately
							onStatusChange('scheduled');
							changeProgress({ active: false, skippedSetIds: [] });
							onClose?.();
						}}
					/>
					</>
				)}

        <WorkoutButton
          label="Edit Workout"
          icon={<Pencil size={18} />}
          variant="secondary"
          onClick={() => navigate(`/plan?importWorkout=${workoutId}`)}
        />
				<WorkoutButton
          label={isDuplicating ? 'Duplicating...' : 'Duplicate Workout'}
          icon={<Copy size={18} />}
          variant="secondary"
          onClick={async () => {
            if (authLoading || !userId) return;
            setIsDuplicating(true);
            setDuplicateMessage(null);
            setDuplicateError(null);
            try {
              const duplicateDate = new Date().toISOString().split('T')[0];
							const builderExercises = toBuilderExercises(exercises);
              const { data, error } = await duplicateWorkoutFromExercises({
                userId,
                exercises: builderExercises,
                date: duplicateDate,
              });

							if (error || !data) {
                throw new Error(error ?? 'Failed to duplicate workout.');
              }

              setDuplicateMessage('Workout duplicated! Redirecting...');
              navigate(`/workout/${data.id}`);
            } catch (error) {
              console.error('Failed to duplicate workout:', error);
              setDuplicateError('Failed to duplicate workout.');
            } finally {
              setIsDuplicating(false);
            }
          }}
          disabled={isDuplicating}
        />

        <WorkoutButton
          label="Create Template"
          icon={<PackagePlus size={18} />}
          variant="secondary"
          onClick={async () => {
            const name = window.prompt('Name your template:');
            if (!name) return;

						if (authLoading || !userId) return;

            const { data: template } = await supabase
              .from('templates')
              .insert({
                name,
                source_workout_id: workoutId,
                created_at: new Date().toISOString(),
								user_id: userId,
              })
              .select()
              .single();

            if (!template) return;

						const inserts = exercises
						  .map(we => {
						    const exerciseId = we.exercise?.id ?? we.exercise_id;

								if (!exerciseId) {
								  console.warn('Skipping exercise with missing exercise identifier', we);
								  return null;
								}

						    return {
						      template_id: template.id,
						      exercise_id: exerciseId, // 🔑 CORRECT SOURCE
						      order: we.order,
						      sets: we.workout_sets.length,
						      reps: we.workout_sets[0]?.reps ?? 8,
						    };
						  })
							.filter((row): row is NonNullable<typeof row> => row !== null);

						if (inserts.length === 0) {
						  showAlert('No exercises were available to add to the template.', { tone: 'error' });
							return;
						}

						const { error: templateExerciseError } = await supabase
						  .from('template_exercises')
						  .insert(inserts);

						if (templateExerciseError) {
						  console.error(templateExerciseError);
						  showAlert('Failed to add exercises to the template.', { tone: 'error' });
						  return;
						}

            navigate('/templates');
          }}
        />

        <WorkoutButton
          label="Delete Workout"
          icon={<Trash2 size={18} />}
          variant="primary"
          intent="danger"
          onClick={async () => {
            onDelete();
          }}
        />
      </div>
    </div>
  );
}

export interface WorkoutSaveOptions {
  announceSuccess?: boolean;
}
