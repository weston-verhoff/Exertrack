import { Check, Dumbbell } from 'lucide-react';
import { WorkoutExercise, WorkoutSet } from '../types/workout';

interface Props {
  exercises: WorkoutExercise[];
  active: boolean;
  completed: boolean;
  current: { exercise: WorkoutExercise; set: WorkoutSet } | null;
  skippedSetIds: string[];
  weightUnit: string;
  busy: boolean;
  onStart: () => void;
  onSetComplete: () => void;
  onSkipSet: () => void;
  onMarkAllComplete: () => void;
  onFinish: () => void;
}

function setMetrics(exercise: WorkoutExercise, set: WorkoutSet, weightUnit: string) {
  if (exercise.exercise?.exercise_type === 'cardio') {
    const minutes = Math.round((set.duration_seconds ?? 0) / 60);
    const distance = set.distance_value;
    return [
      { value: minutes, label: 'min' },
      ...(distance != null
        ? [{ value: distance, label: (set.distance_unit ?? exercise.exercise.default_distance_unit ?? 'mi').toUpperCase() }]
        : []),
    ];
  }
  return [
    { value: set.reps ?? 0, label: 'REPS' },
    { value: set.weight ?? 0, label: weightUnit },
  ];
}

function dotState(set: WorkoutSet, current: WorkoutSet, skippedSetIds: string[]) {
  if (set.completed) return 'complete';
  if (set.set_number === current.set_number) return 'active';
  if (set.id && skippedSetIds.includes(set.id)) return 'skipped';
  return 'future';
}

export function WorkoutProgressBanner({
  exercises, active, completed, current, skippedSetIds, weightUnit, busy,
  onStart, onSetComplete, onSkipSet, onMarkAllComplete, onFinish,
}: Props) {
  const ordered = [...exercises].sort((a, b) => a.order - b.order);
  const sets = ordered.flatMap((exercise) => exercise.workout_sets);
  const handledCount = ordered.reduce((count, exercise) => count + exercise.workout_sets.filter((set) => set.completed || (set.id && skippedSetIds.includes(set.id))).length, 0);
  const allComplete = handledCount === sets.length;
  const percent = sets.length ? Math.round((handledCount / sets.length) * 100) : 0;
  const currentExerciseName = current?.exercise.exercise?.name ?? 'Unknown exercise';
  const currentExerciseSets = current
    ? [...current.exercise.workout_sets].sort((a, b) => a.set_number - b.set_number)
    : [];
  const dotDescription = currentExerciseSets
    .map((set) => `Set ${set.set_number} ${dotState(set, current!.set, skippedSetIds)}`)
    .join(', ');

  return (
    <section className={`workout-progress${active && !completed ? ' workout-progress--active' : ''}`} aria-label="Workout progress">
      {completed ? (
        <div className="workout-progress__completed" role="status">
          <span className="workout-progress__completed-icon"><Check aria-hidden="true" size={34} /></span>
          <strong>Great Job!</strong>
          <span>Workout complete</span>
        </div>
      ) : active ? (
        <>
          <div className="workout-progress__bar" role="progressbar" aria-label="Workout complete" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="workout-progress__body">
            <div className="workout-progress__main">
              <div className="workout-progress__next" aria-live="polite">
                {allComplete ? <strong>All sets handled</strong> : current ? (
                  <>
                    <strong className="workout-progress__exercise-name" title={currentExerciseName}>{currentExerciseName}</strong>
                    <span className="workout-progress__set-number">Set {current.set.set_number}</span>
                    <span className="workout-progress__set-dots" role="img" aria-label={`${currentExerciseName}: ${dotDescription}`}>
                      {currentExerciseSets.map((set) => {
                        const isActive = !set.completed && set.set_number === current.set.set_number;
                        return (
                          <svg
                            key={set.id ?? set.set_number}
                            aria-hidden="true"
                            focusable="false"
                            viewBox="0 0 18 18"
                            className={`workout-progress__set-dot${set.completed ? ' workout-progress__set-dot--filled' : ''}${isActive ? ' workout-progress__set-dot--active' : ''}`}
                          >
                            <circle className="workout-progress__set-dot-outer" cx="9" cy="9" r="7" />
                            {(set.completed || isActive) && (
                              <circle className="workout-progress__set-dot-inner" cx="9" cy="9" r="4" />
                            )}
                          </svg>
                        );
                      })}
                    </span>
                  </>
                ) : <strong>No sets remaining</strong>}
              </div>
              {current && !allComplete && (
                <>
                  <div className="workout-progress__metrics">
                    {setMetrics(current.exercise, current.set, weightUnit).map((metric) => (
                      <div className="workout-progress__metric" key={metric.label}>
                        <strong>{metric.value}</strong><span>{metric.label}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <div className="workout-progress__links">
                {!allComplete && <button type="button" onClick={onSkipSet} disabled={busy}>Skip set</button>}
                <button type="button" onClick={onMarkAllComplete} title="Complete remaining sets for this exercise" disabled={busy || allComplete || sets.length === 0}>Mark All Complete</button>
              </div>
            </div>
            <button className="workout-progress__primary" type="button" onClick={allComplete ? onFinish : onSetComplete} disabled={busy || (!allComplete && !current)}>
              <Check aria-hidden="true" size={28} />
              <span>{allComplete ? 'Finish Workout' : 'Set Complete'}</span>
            </button>
          </div>
        </>
      ) : (
        <div className="workout-progress__body">
          <div className="workout-progress__main">
            <ul className="workout-progress__preview">
              {ordered.slice(0, 3).map((exercise) => {
                const firstSet = [...exercise.workout_sets].sort((a, b) => a.set_number - b.set_number)[0];
                const isCardio = exercise.exercise?.exercise_type === 'cardio';
                return <li key={exercise.id}>
                  <strong>{exercise.exercise?.name ?? 'Unknown exercise'}</strong>
                  <span>{exercise.workout_sets.length} {isCardio ? 'segments' : 'sets'}{firstSet && !isCardio ? ` · ${firstSet.reps ?? 0} reps · up to ${Math.max(...exercise.workout_sets.map((set) => set.weight ?? 0))} ${weightUnit}` : ''}{firstSet && isCardio ? ` · ${Math.round((firstSet.duration_seconds ?? 0) / 60)} min` : ''}</span>
                </li>;
              })}
            </ul>
            {ordered.length > 3 && <span className="workout-progress__more">+ {ordered.length - 3} more</span>}
            {ordered.length === 0 && <p className="workout-progress__empty">No exercises added yet.</p>}
          </div>
          <div className="workout-progress__side">
            <button className="workout-progress__primary" type="button" onClick={onStart} disabled={busy || sets.length === 0}>
              <Dumbbell aria-hidden="true" size={30} /><span>Start</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
