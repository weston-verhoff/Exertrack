import { useEffect, useRef, useState } from 'react';
import { ComponentTone } from '../utils/componentTone';
import { fetchWorkoutById, saveWorkout } from '../services/workoutService';
import { Workout } from '../types/workout';
import { useAuth } from '../context/AuthContext';
import { Drawer } from './Drawer';
import { WorkoutManagement } from './WorkoutManagement';
import { ActiveWorkoutView } from '../pages/active_workout';

interface Props {
  workout: Workout;
  isOpen: boolean;
  onClose: () => void;
  onDelete: (id: string) => void;
  onStatusChange: (id: string, status: string) => void;
  onWorkoutUpdated: (workout: Workout) => void;
  tone?: ComponentTone;
}

const cloneExercises = (workout: Workout) =>
  workout.workout_exercises.map(exercise => ({
    ...exercise,
    workout_sets: exercise.workout_sets.map(set => ({ ...set })),
  }));

export function WorkoutDetailsDrawer({
  workout,
  isOpen,
  onClose,
  onDelete,
  onStatusChange,
  onWorkoutUpdated,
  tone,
}: Props) {
  const { userId } = useAuth();
  const [editedDate, setEditedDate] = useState(workout.date);
  const [editedNotes, setEditedNotes] = useState(workout.notes ?? '');
  const [localStatus, setLocalStatus] = useState(workout.status);
  const [editedExercises, setEditedExercises] = useState(() => cloneExercises(workout));
  const [isSaving, setIsSaving] = useState(false);
  const [executionOpen, setExecutionOpen] = useState(() => isOpen && workout.status?.trim().toLowerCase() === 'in_progress');
  const previousOpen = useRef(isOpen);
  const previousWorkoutId = useRef(workout.id);

  useEffect(() => {
    if (isOpen && (!previousOpen.current || previousWorkoutId.current !== workout.id)) {
      setExecutionOpen(workout.status?.trim().toLowerCase() === 'in_progress');
    } else if (!isOpen) {
      setExecutionOpen(false);
    }
    previousOpen.current = isOpen;
    previousWorkoutId.current = workout.id;
  }, [isOpen, workout.id, workout.status]);

  useEffect(() => {
    setEditedDate(workout.date);
    setLocalStatus(workout.status);
    setEditedExercises(cloneExercises(workout));
  }, [workout, isOpen]);

  useEffect(() => {
    setEditedNotes(workout.notes ?? '');
  }, [workout.id, workout.notes, isOpen]);

  const applyWorkout = (updated: Workout) => {
    setEditedDate(updated.date);
    setEditedNotes(updated.notes ?? '');
    setLocalStatus(updated.status);
    setEditedExercises(cloneExercises(updated));
    onWorkoutUpdated(updated);
  };

  const refreshWorkout = async () => {
    if (!userId) return;
    const result = await fetchWorkoutById({ workoutId: workout.id, userId });
    if (result.data) applyWorkout(result.data);
  };

  const resetAndClose = () => {
    if (executionOpen) void refreshWorkout();
    setExecutionOpen(false);
    setEditedDate(workout.date);
    setEditedNotes(workout.notes ?? '');
    setLocalStatus(workout.status);
    setEditedExercises(cloneExercises(workout));
    onClose();
  };

  return (
    <Drawer isOpen={isOpen} onClose={resetAndClose} width={520} tone={tone} showCloseButton={!executionOpen}>
      {executionOpen ? <ActiveWorkoutView
        workoutId={workout.id}
        embedded
        onLeave={() => { void refreshWorkout(); setExecutionOpen(false); }}
        onClose={resetAndClose}
        onFinished={updated => { applyWorkout(updated); setExecutionOpen(false); }}
      /> : <WorkoutManagement
        workoutId={workout.id}
        date={editedDate}
        notes={editedNotes}
        status={workout.status?.trim().toLowerCase() === 'completed' ? 'completed' : localStatus}
        exercises={editedExercises}
        onClose={resetAndClose}
        onStartExecution={() => setExecutionOpen(true)}
        onDateChange={setEditedDate}
        onNotesChange={setEditedNotes}
        onStatusChange={status => {
          setLocalStatus(status);
          onStatusChange(workout.id, status);
        }}
        onOtherWorkoutStatusChange={onStatusChange}
        isSaving={isSaving}
        onSave={async () => {
          setIsSaving(true);
          try {
            if (!userId) throw new Error('Missing user context');

            const { error } = await saveWorkout({
              workoutId: workout.id,
              date: editedDate,
              notes: editedNotes,
              status: localStatus,
              exercises: editedExercises,
              userId,
            });
            if (error) throw new Error(error);

            onWorkoutUpdated({
              ...workout,
              date: editedDate,
              notes: editedNotes,
              status: localStatus,
              workout_exercises: editedExercises,
            });
            onClose();
            return true;
          } catch (error) {
            console.error('Failed to save workout:', error);
            return false;
          } finally {
            setIsSaving(false);
          }
        }}
        onDelete={() => {
          onDelete(workout.id);
          resetAndClose();
        }}
      />}
    </Drawer>
  );
}
