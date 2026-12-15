import { CardioMetrics, ExerciseType } from './workout';

export interface BuilderWorkoutSet extends CardioMetrics {
  set_number: number;
  reps?: number | null;
  weight?: number | null;
  target_reps?: number | null;
  target_weight?: number | null;
  target_duration_seconds?: number | null;
  target_distance_value?: number | null;
  intensity_type?: string;
  notes?: string;
}

export interface BuilderExerciseConfig {
  id: string;
  workout_exercise_id?: string;
  exercise_id: string;
  name: string;
  target_muscle?: string;
  exercise_type: ExerciseType;
  track_laps?: boolean;
  sets: BuilderWorkoutSet[];
  order: number;
}
