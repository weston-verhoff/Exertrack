import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useExercises } from '../hooks/useExercises';
import { ImportTemplate, useTemplates } from '../hooks/useTemplates';
import { supabase } from '../supabase/client';
import { useAuth } from '../context/AuthContext';
import { getAccountSettings } from '../services/accountService';
import { Drawer } from '../components/Drawer';
import { WorkoutButton } from '../components/WorkoutButton';
import { SwitchField } from '../components/SwitchField';
import { WorkoutVolume } from '../components/WorkoutVolume';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, GripVertical, Plus, Search, X } from 'lucide-react';
import '../styles/plan.css';
import { BuilderExerciseConfig } from '../types/workoutBuilder';
import { DistanceUnit, ExerciseType, WorkoutExercise } from '../types/workout';
import { useSystemAlerts } from '../context/SystemAlertContext';
import { normalizeMuscleGroup } from '../utils/normalizeMuscleGroup';
import {
  createWorkoutFromBuilder,
  fetchTemplateBuilderExercises,
  fetchWorkoutBuilderExercises,
  updateWorkoutFromBuilder,
} from '../services/workoutService';
import {
  getDefaultDistanceUnit,
  getDistanceUnitOptions,
  getWeightUnitLabel,
  normalizeDistanceUnit,
} from '../utils/unitPreferences';

type BuilderField = 'sets' | 'reps' | 'weight' | 'duration_seconds' | 'distance_value';

const exercisePreview = (templates: ImportTemplate[]) => {
  const names = templates.flatMap(template => template.template_exercises.map(item => item.exercise?.name).filter((name): name is string => Boolean(name)));
  return Array.from(new Set(names)).join(', ') || 'No exercises yet';
};

const formatPlannerDate = (value: string) => {
  const date = new Date(`${value}T12:00:00`);
  if (!value || Number.isNaN(date.getTime())) return 'Select date';
  const includeYear = date.getFullYear() !== new Date().getFullYear();
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(includeYear ? { year: 'numeric' } : {}) });
};

type BuilderRowProps = {
  exercise: BuilderExerciseConfig;
  weightUnitLabel: string;
  onChange: (
    id: string,
    field: BuilderField,
    value: number | null
  ) => void;
  onRemove: (exerciseId: string, configId: string) => void;
};

type BuilderNumberInputProps = {
  value: number | null;
  onChange: (value: number | null) => void;
  ariaLabel: string;
  placeholder?: string;
  allowEmpty?: boolean;
};

function BuilderNumberInput({ value, onChange, ariaLabel, placeholder, allowEmpty = false }: BuilderNumberInputProps) {
  const [displayValue, setDisplayValue] = useState<string>(value == null ? '' : String(value));

  useEffect(() => {
    if (displayValue === '' && value === 0) return;
    const next = value == null ? '' : String(value);
    if (displayValue !== next) {
      setDisplayValue(next);
    }
  }, [displayValue, value]);

  return (
    <input
      className="metric-field__control"
      aria-label={ariaLabel}
      placeholder={placeholder}
      type="text"
      inputMode="decimal"
      value={displayValue}
      onChange={e => {
        const rawValue = e.target.value;
        setDisplayValue(rawValue);
        const numeric = rawValue === '' ? (allowEmpty ? null : 0) : Number(rawValue);
        onChange(numeric === null || Number.isFinite(numeric) ? numeric : 0);
      }}
    />
  );
}

export function BuilderRow({
  exercise,
  weightUnitLabel,
  onChange,
  onRemove,
}: BuilderRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({
      id: exercise.id,
    });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
      <div ref={setNodeRef} style={style} className="builder-row">
      <button type="button" className="drag-handle" aria-label={`Reorder ${exercise.name}`} {...attributes} {...listeners}>
        <GripVertical aria-hidden="true" size={22} />
      </button>
      

      <div className="builder-row__info">
        <div className="builder-row__name">{exercise.name}</div>
        <div className="builder-row__muscle">
          {exercise.target_muscle ?? 'Full Body'}
        </div>
      </div>

      <div className="builder-row__stats">
        {(exercise.exercise_type === 'strength' || exercise.track_laps) && (
          <label className="stat-field metric-field">
            <BuilderNumberInput
              value={exercise.sets.length}
              ariaLabel={`${exercise.name} ${exercise.exercise_type === 'cardio' ? 'laps' : 'sets'}`}
              onChange={value => onChange(exercise.id, 'sets', value)}
            />
            <span className="stat-label metric-field__label">{exercise.exercise_type === 'cardio' ? 'LAPS' : 'SETS'}</span>
          </label>
        )}
        {exercise.exercise_type === 'cardio' ? <>
        <label className="stat-field metric-field">
          <BuilderNumberInput ariaLabel={`${exercise.name} minutes`} value={Math.round((exercise.sets[0]?.duration_seconds ?? 0) / 60)} onChange={value => onChange(exercise.id, 'duration_seconds', (value ?? 0) * 60)} />
          <span className="stat-label metric-field__label">MIN</span>
        </label>
        <label className="stat-field metric-field">
          <BuilderNumberInput ariaLabel={`${exercise.name} distance`} value={exercise.sets[0]?.distance_value ?? 0} onChange={value => onChange(exercise.id, 'distance_value', value)} />
          <span className="stat-label metric-field__label">
            DIST ({(exercise.sets[0]?.distance_unit ?? 'mi').toUpperCase()})
          </span>
        </label>
        </> : <>
        <label className="stat-field metric-field">
          <BuilderNumberInput
            value={exercise.sets[0]?.reps ?? 0}
            ariaLabel={`${exercise.name} repetitions`}
            onChange={value => onChange(exercise.id, 'reps', value)}
          />
          <span className="stat-label metric-field__label">REPS</span>
        </label>
        <label className="stat-field metric-field">
          <BuilderNumberInput
            value={exercise.sets[0]?.weight ?? null}
            ariaLabel={`${exercise.name} weight in ${weightUnitLabel}`}
            placeholder={exercise.sets[0]?.weight == null ? '—' : undefined}
            allowEmpty
            onChange={value => onChange(exercise.id, 'weight', value)}
          />
          <span className="stat-label metric-field__label">{weightUnitLabel}</span>
        </label>
        </>}
      </div>
      <button
        type="button"
        className="remove-chip"
        onClick={() => onRemove(exercise.exercise_id, exercise.id)}
        aria-label={`Remove ${exercise.name}`}
      >
        <X aria-hidden="true" size={20} />
      </button>
    </div>
  );
}

export default function PlanSession() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
	const {
    exercises,
    loading: loadingExercises,
    refetch,
    addExercise,
  } = useExercises();
  const { templates, groups, loading: loadingTemplates, error: templatesError } = useTemplates();
  const { user, userId, loading: authLoading } = useAuth();
  const accountSettings = user ? getAccountSettings(user) : null;
  const distanceSystem = accountSettings?.distanceSystem ?? 'imperial';
  const weightUnitLabel = getWeightUnitLabel(accountSettings?.weightSystem ?? 'imperial');
  const defaultDistanceUnit = getDefaultDistanceUnit(distanceSystem);

  const queryTemplateId = searchParams.get('importTemplate');
  const queryWorkoutId = searchParams.get('importWorkout');
  const editTemplateId = searchParams.get('editTemplate');
  const isEditingTemplate = editTemplateId !== null;
  const editingWorkoutId = queryWorkoutId ?? undefined;
  const activeTemplateId = editTemplateId ?? queryTemplateId ?? undefined;
  const isEditingWorkout = Boolean(editingWorkoutId);

  const [searchQuery, setSearchQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [recentExerciseIds, setRecentExerciseIds] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState(
    () => {
      const requestedDate = searchParams.get('date');
      return requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) && !Number.isNaN(new Date(`${requestedDate}T12:00:00`).getTime())
        ? requestedDate
        : new Date().toISOString().split('T')[0];
    }
  );
  const [selectedExercisesData, setSelectedExercisesData] = useState<
    BuilderExerciseConfig[]
  >([]);
  const [customName, setCustomName] = useState('');
  const [customMuscle, setCustomMuscle] = useState('');
  const [customExerciseType, setCustomExerciseType] = useState<ExerciseType>('strength');
  const [customDistanceUnit, setCustomDistanceUnit] = useState<DistanceUnit>('mi');
  const [customTrackLaps, setCustomTrackLaps] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [selectedTemplateGroupId, setSelectedTemplateGroupId] = useState<string | null>(null);
  const [showTemplateGroup, setShowTemplateGroup] = useState(false);
  const groupTriggerRef = useRef<HTMLButtonElement | null>(null);
  const groupBackRef = useRef<HTMLButtonElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastImportedKey, setLastImportedKey] = useState<string | null>(null);
  const { dismissAlertGroup, showAlert } = useSystemAlerts();

  useEffect(() => {
    if (!statusMessage) return;
    const tone = /saved|updated/i.test(statusMessage) ? 'success' : 'info';
    showAlert(statusMessage, { tone, replaceKey: 'plan-save' });
  }, [showAlert, statusMessage]);

  useEffect(() => {
    if (!errorMessage) return;
    dismissAlertGroup('plan-save');
    showAlert(errorMessage, { tone: 'error' });
  }, [dismissAlertGroup, errorMessage, showAlert]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  useEffect(() => {
    setCustomDistanceUnit(current => normalizeDistanceUnit(current, distanceSystem));
  }, [distanceSystem]);

  const importKey = useMemo(() => {
    if (queryTemplateId) return `template:${queryTemplateId}`;
    if (queryWorkoutId) return `workout:${queryWorkoutId}`;
		if (editTemplateId) return `template:${editTemplateId}`;
    return null;
  }, [queryTemplateId, queryWorkoutId, editTemplateId]);

  useEffect(() => {
    if (!userId) { setRecentExerciseIds([]); return; }
    setRecentExerciseIds([]);
    let active = true;
    async function loadRecent() {
      const today = new Date().toISOString().split('T')[0];
      const { data, error } = await supabase.from('workout_exercises')
        .select('exercise_id, workout:workout_id!inner(date,status,user_id), workout_sets(completed)')
        .eq('workout.user_id', userId)
        .eq('workout.status', 'completed')
        .lte('workout.date', today);
      if (error) { console.error('Failed to load recently used exercises:', error); return; }
      const ids = new Set<string>();
      const sortedHistory = [...(data ?? [])].sort((a, b) => {
        const aWorkout = Array.isArray(a.workout) ? a.workout[0] : a.workout;
        const bWorkout = Array.isArray(b.workout) ? b.workout[0] : b.workout;
        return (bWorkout?.date ?? '').localeCompare(aWorkout?.date ?? '');
      });
      for (const row of sortedHistory) {
        if ((row.workout_sets ?? []).some((set: { completed: boolean }) => set.completed)) ids.add(row.exercise_id);
        if (ids.size >= 4) break;
      }
      if (active && ids.size > 0) setRecentExerciseIds(Array.from(ids));
    }
    void loadRecent();
    return () => { active = false; };
  }, [userId]);

  const muscleOptions = useMemo(() => Array.from(new Set<string>(exercises.map(e => e.target_muscle).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [exercises]);
  const typeOptions = useMemo(() => Array.from(new Set<string>(exercises.map(e => e.exercise_type ?? 'strength'))).sort(), [exercises]);
  const filteredExercises = useMemo(() => exercises.filter(e => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return (!query || e.name.toLocaleLowerCase().includes(query) || (e.target_muscle ?? '').toLocaleLowerCase().includes(query))
      && (!muscleFilter || e.target_muscle === muscleFilter)
      && (!typeFilter || (e.exercise_type ?? 'strength') === typeFilter);
  }).sort((a, b) => a.name.localeCompare(b.name)), [exercises, searchQuery, muscleFilter, typeFilter]);
  const recentExercises = useMemo(() => recentExerciseIds.map(id => filteredExercises.find(e => e.id === id)).filter((e): e is typeof exercises[number] => Boolean(e)), [recentExerciseIds, filteredExercises]);

  useEffect(() => {
    if (authLoading || !importKey || !userId) return;
    if (lastImportedKey === importKey) return;

    async function fetchImportedData() {
      try {
        let cleaned: BuilderExerciseConfig[] = [];
        let importedDate: string | null = null;

				const templateId = queryTemplateId ?? editTemplateId;

        if (templateId) {
          const { data, error } = await fetchTemplateBuilderExercises(
            templateId
          );
          if (error) throw new Error(error);
          cleaned = data ?? [];
        } else if (queryWorkoutId) {
          const { data, error } = await fetchWorkoutBuilderExercises(
            queryWorkoutId
          );
          if (error) throw new Error(error);
          cleaned = data?.exercises ?? [];
          importedDate = data?.date ?? null;
        }

        if (cleaned.length > 0) {
          const sorted = [...cleaned]
            .sort((a, b) => a.order - b.order)
            .map(exercise =>
              exercise.exercise_type === 'cardio'
                ? {
                    ...exercise,
                    sets: exercise.sets.map(set => ({
                      ...set,
                      distance_unit: normalizeDistanceUnit(
                        set.distance_unit,
                        distanceSystem
                      ),
                    })),
                  }
                : exercise
            );
          setSelectedExercisesData(sorted);
          if (importedDate) setSelectedDate(importedDate);
          setLastImportedKey(importKey);
        }
      } catch (err) {
        console.error('[IMPORT] Failed:', err);
      }
    }

    fetchImportedData();
  }, [
    authLoading,
    importKey,
    lastImportedKey,
    queryTemplateId,
    queryWorkoutId,
    userId,
		addExercise,
    editTemplateId,
    distanceSystem,
  ]);

  const toggleExercise = (exerciseId: string) => {
    setSelectedExercisesData(prev => {
      const exercise = exercises.find(e => e.id === exerciseId);
      if (!exercise) return prev;

      const newExercise: BuilderExerciseConfig = {
        id: `manual-${exercise.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        exercise_id: exercise.id,
        name: exercise.name,
        target_muscle: exercise.target_muscle,
        exercise_type: exercise.exercise_type ?? 'strength',
        track_laps: Boolean(exercise.track_laps),
        order: prev.length,
        sets: Array.from({ length: exercise.exercise_type === 'cardio' ? 1 : 3 }, (_, idx) => ({
          set_number: idx + 1,
          reps: exercise.exercise_type === 'cardio' ? null : 8,
          weight: exercise.exercise_type === 'cardio' ? null : 0,
          duration_seconds: exercise.exercise_type === 'cardio' ? 1800 : null,
          distance_unit:
            exercise.exercise_type === 'cardio'
              ? normalizeDistanceUnit(
                  exercise.default_distance_unit,
                  distanceSystem
                )
              : null,
          intensity_type: 'normal',
        })),
      };

      return [...prev, newExercise];
    });
  };

  const handleChangeExercise = (
    id: string,
    field: BuilderField,
    value: number | null
  ) => {
    setSelectedExercisesData(prev =>
      prev.map(ex => {
        if (ex.id !== id) return ex;

        const nextSets = [...ex.sets];

        if (field === 'sets') {
          const count = Math.max(0, Number(value));
          if (count > nextSets.length) {
            nextSets.push(
              ...Array.from({ length: count - nextSets.length }, (_, idx) => ({
                set_number: nextSets.length + idx + 1,
                reps: nextSets[0]?.reps ?? 8,
                weight: nextSets[0]?.weight ?? 0,
                intensity_type: 'normal',
                duration_seconds: ex.exercise_type === 'cardio' ? nextSets[0]?.duration_seconds ?? 1800 : null,
                distance_value: ex.exercise_type === 'cardio' ? nextSets[0]?.distance_value ?? null : null,
                distance_unit:
                  ex.exercise_type === 'cardio'
                    ? normalizeDistanceUnit(
                        nextSets[0]?.distance_unit,
                        distanceSystem
                      )
                    : null,
                calories: ex.exercise_type === 'cardio' ? nextSets[0]?.calories ?? null : null,
              }))
            );
          } else {
            nextSets.splice(count);
          }
          nextSets.forEach((set, idx) => {
            set.set_number = idx + 1;
          });
        }

        if (field === 'reps') {
          const reps = Math.max(0, Number(value));
          nextSets.forEach(set => {
            set.reps = reps;
          });
        }

        if (field === 'weight') {
          const weight = value === null ? null : Math.max(0, Number(value));
          nextSets.forEach(set => {
            set.weight = weight;
          });
        }

        if (field === 'duration_seconds' || field === 'distance_value') {
          nextSets.forEach(set => { set[field] = Math.max(0, Number(value)); });
        }
        return { ...ex, sets: nextSets };
      })
    );
  };

  const handleRemoveExercise = (exerciseId: string, configId: string) => {
    setSelectedExercisesData(prev =>
      prev
        .filter(ex => ex.id !== configId)
        .map((ex, idx) => ({ ...ex, order: idx }))
    );
  };

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = selectedExercisesData.findIndex(ex => ex.id === active.id);
    const newIndex = selectedExercisesData.findIndex(ex => ex.id === over.id);

    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(selectedExercisesData, oldIndex, newIndex).map(
      (ex, idx) => ({ ...ex, order: idx })
    );
    setSelectedExercisesData(reordered);
  };

  const addCustomExercise = async () => {
    if (!userId) return;
    if (!customName || !customMuscle) return;

    const { data, error } = await supabase
      .from('exercises')
      .insert([
        {
          name: customName,
          target_muscle: normalizeMuscleGroup(customMuscle),
          is_custom: true,
          user_id: userId,
          exercise_type: customExerciseType,
          default_distance_unit:
            customExerciseType === 'cardio' ? customDistanceUnit : null,
          track_laps: customExerciseType === 'cardio' && customTrackLaps,
        },
      ])
      .select();

    if (error) {
      console.error('Error adding custom exercise:', error);
    } else if (data && data[0]) {
			const newExercise = data[0];
      addExercise(newExercise);
      setCustomName('');
      setCustomMuscle('');
      setCustomExerciseType('strength');
      setCustomDistanceUnit(defaultDistanceUnit);
      setCustomTrackLaps(false);
      setAddingCustom(false);
      await refetch();
    }
  };

	const closeCustomDrawer = () => {
    setAddingCustom(false);
  };

  const handleSaveTemplate = async (configured: BuilderExerciseConfig[]) => {
    if (!userId) {
      throw new Error('No authenticated user.');
    }
    if (!activeTemplateId) {
      throw new Error('No active template selected.');
    }

    const inserts = configured
      .filter(ex => !!ex.exercise_id)
      .map((ex, i) => ({
        template_id: activeTemplateId,
        exercise_id: ex.exercise_id,
        sets: ex.sets.length,
        reps: ex.sets[0]?.reps ?? 8,
        weight: ex.sets[0]?.weight ?? null,
        duration_seconds: ex.sets[0]?.duration_seconds ?? null,
        distance_value: ex.sets[0]?.distance_value ?? null,
        distance_unit: ex.sets[0]?.distance_unit ?? null,
        calories: ex.sets[0]?.calories ?? null,
        average_heart_rate: ex.sets[0]?.average_heart_rate ?? null,
        resistance: ex.sets[0]?.resistance ?? null,
        incline: ex.sets[0]?.incline ?? null,
        order: i,
      }));

    if (inserts.length === 0) {
      throw new Error('Add at least one valid exercise before saving.');
    }

    const { error: deleteError } = await supabase
      .from('template_exercises')
      .delete()
      .eq('template_id', activeTemplateId);

    if (deleteError) {
      console.error('Error clearing existing template exercises:', deleteError);
      throw deleteError;
    }

    const { error: insertError } = await supabase
      .from('template_exercises')
      .insert(inserts);

    if (insertError) {
      console.error('Error saving template exercises:', insertError);
      throw insertError;
    }

    navigate('/templates');
  };

  const handleSaveWorkout = async () => {
    if (authLoading || !userId) {
      setErrorMessage('Please wait for session to load.');
      return;
    }

    const validExercises = selectedExercisesData.filter(e => !!e.exercise_id);
    if (validExercises.length === 0) {
      setErrorMessage('Add at least one exercise to your workout.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) || Number.isNaN(Date.parse(`${selectedDate}T12:00:00`))) {
      setErrorMessage('Select a valid workout date.');
      return;
    }
    const invalid = validExercises.find(ex => ex.sets.length < 1 || ex.sets.some(set =>
      ex.exercise_type === 'strength'
        ? !Number.isFinite(set.reps) || Number(set.reps) < 1 || (set.weight != null && (!Number.isFinite(set.weight) || set.weight < 0))
        : (!Number.isFinite(set.duration_seconds) || Number(set.duration_seconds) < 0 || !Number.isFinite(set.distance_value ?? 0) || Number(set.distance_value ?? 0) < 0 || (Number(set.duration_seconds) === 0 && Number(set.distance_value ?? 0) === 0))
    ));
    if (invalid) {
      setErrorMessage(`Check the sets and measurements for ${invalid.name}.`);
      return;
    }

    const normalizedExercises = validExercises.map((ex, idx) => ({
      ...ex,
      order: idx,
    }));

    setErrorMessage(null);
    setStatusMessage(
      isEditingWorkout ? 'Updating workout...' : 'Saving workout...'
    );
    setSaving(true);

    try {
      if (isEditingWorkout && editingWorkoutId) {
        setStatusMessage('Refreshing workout...');
				const { error } = await updateWorkoutFromBuilder({
          workoutId: editingWorkoutId,
          date: selectedDate,
          exercises: normalizedExercises,
        });

        if (error) {
          throw new Error(error);
        }

        setStatusMessage('Workout updated! Redirecting...');
        navigate(`/workout/${editingWorkoutId}`);
        setSaving(false);
        return;
      }

      setStatusMessage('Creating workout...');
			const { data, error } = await createWorkoutFromBuilder({
        userId,
        date: selectedDate,
        exercises: normalizedExercises,
      });

      if (error || !data) {
        setErrorMessage(error ?? 'Failed to create workout.');
        setSaving(false);
        return;
      }
      setStatusMessage('Workout saved! Redirecting...');
      navigate(`/workout/${data.id}`);
    } catch (err) {
      console.error('Unexpected error saving workout:', err);
      setErrorMessage('Failed to save workout. Please try again.');
      setStatusMessage(null);
    } finally {
      setSaving(false);
    }
  };

  const handlePrimarySave = async () => {
    if (isEditingTemplate) {
      if (selectedExercisesData.some(ex => ex.sets.length < 1)) { setErrorMessage('Each exercise needs at least one set.'); return; }
      setSaving(true);
      setStatusMessage('Saving template...');
      setErrorMessage(null);
      try {
        await handleSaveTemplate(selectedExercisesData);
        setStatusMessage('Template saved! Redirecting...');
      } catch (err: any) {
        const message =
          err?.message ?? 'Failed to save template. Please try again.';
        setErrorMessage(message);
        setStatusMessage(null);
      } finally {
        setSaving(false);
      }
    } else {
      await handleSaveWorkout();
    }
  };

  const sortedBuilderExercises = useMemo(
    () => [...selectedExercisesData].sort((a, b) => a.order - b.order),
    [selectedExercisesData]
  );
  const plannedVolumeExercises = useMemo<WorkoutExercise[]>(() => sortedBuilderExercises.map(ex => ({
    id: ex.id,
    exercise_id: ex.exercise_id,
    order: ex.order,
    exercise: { id: ex.exercise_id, name: ex.name, target_muscle: ex.target_muscle ?? '', exercise_type: ex.exercise_type },
    workout_sets: ex.sets,
  })), [sortedBuilderExercises]);
  const totalPlannedSets = sortedBuilderExercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  const hasPlannedVolume = sortedBuilderExercises.some(ex => ex.exercise_type !== 'cardio' && ex.sets.length > 0);

  const primaryButtonLabel = isEditingTemplate
    ? 'Save Template'
    : isEditingWorkout
    ? 'Update Workout'
    : 'Create Workout';

  const activeGroup = groups?.find(group => group.id === selectedTemplateGroupId);
  const ungroupedTemplates = (templates ?? []).filter(template => !template.group_id);
  const groupTemplates = (templates ?? []).filter(template => template.group_id === activeGroup?.id);
  useEffect(() => {
    if (!importDrawerOpen || !selectedTemplateGroupId) return;
    if (showTemplateGroup) groupBackRef.current?.focus();
    else groupTriggerRef.current?.focus();
  }, [importDrawerOpen, selectedTemplateGroupId, showTemplateGroup]);
  const openTemplateGroup = (groupId: string, trigger: HTMLButtonElement) => {
    groupTriggerRef.current = trigger;
    setSelectedTemplateGroupId(groupId);
    setShowTemplateGroup(true);
  };
  const closeImportDrawer = () => {
    setImportDrawerOpen(false);
    setShowTemplateGroup(false);
    setSelectedTemplateGroupId(null);
  };
  const importTemplate = (templateId: string) => {
    if (selectedExercisesData.length && !window.confirm('Importing this template will replace the exercises currently in your workout. Continue?')) return;
    closeImportDrawer();
    navigate(`/plan?importTemplate=${templateId}`);
  };
  const renderLibraryItem = (exercise: typeof exercises[number]) => {
    const present = selectedExercisesData.some(item => item.exercise_id === exercise.id);
    return <button key={exercise.id} type="button" className="exercise-library-item" onClick={() => toggleExercise(exercise.id)} aria-label={`Add ${exercise.name}${present ? ' again' : ''}`}>
      <span className="exercise-library-item__copy"><strong>{exercise.name}</strong><small>{exercise.target_muscle} · {exercise.exercise_type === 'cardio' ? 'Cardio' : 'Strength'}{present ? ' · In workout' : ''}</small></span>
      <Plus aria-hidden="true" size={18} />
    </button>;
  };
  const renderImportTemplate = (template: ImportTemplate) => (
    <button key={template.id} type="button" className="template-import-drawer__template" onClick={() => importTemplate(template.id)} aria-label={`Import ${template.name}`}>
      <span className="template-import-drawer__copy">
        <strong>{template.name}</strong>
        <small>{exercisePreview([template])}</small>
      </span>
      <Download aria-hidden="true" size={24} />
    </button>
  );

  return (
    <div className="plan-page">
        <div className="plan-hero color-context color-context--raised color-context--no-surface">
          <div className="plan-title">
            <h1>Plan a Workout</h1>
          </div>

          <div className="plan-grid">
            <div className="plan-workout-column">
            <div className="plan-workout-card sticky-card" data-tone="workout">
              <div className="plan-workout-card__header">
                <div className="plan-date-control">
                  <CalendarDays aria-hidden="true" size={18} />
                  <span aria-hidden="true">{formatPlannerDate(selectedDate)}</span>
                  <ChevronDown aria-hidden="true" size={16} />
                  <input
                    id="plan-date"
                    type="date"
                    aria-label="Workout date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value)}
                    onClick={e => e.currentTarget.showPicker?.()}
                    className="card-date"
                  />
                </div>
                <button type="button" className="plan-import-action" onClick={() => setImportDrawerOpen(true)}><Download aria-hidden="true" size={18} /> Import Template</button>
              </div>

              <div className="plan-workout-card__list">
                {sortedBuilderExercises.length === 0 && (
                  <div className="empty-card">
                    Select exercises from the library or import a template.
                  </div>
                )}

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={sortedBuilderExercises.map(ex => ex.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {sortedBuilderExercises.map(ex => (
                      <BuilderRow
                        key={ex.id}
                        exercise={ex}
                        weightUnitLabel={weightUnitLabel}
                        onChange={handleChangeExercise}
                        onRemove={handleRemoveExercise}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              </div>

              <div className="plan-primary-action">
                {sortedBuilderExercises.length > 0 && <p className="plan-workout-card__summary">{sortedBuilderExercises.length} {sortedBuilderExercises.length === 1 ? 'exercise' : 'exercises'} · {totalPlannedSets} {totalPlannedSets === 1 ? 'set' : 'sets'}</p>}
                <WorkoutButton
                  label={primaryButtonLabel}
                  size="lg"
                  loading={saving}
                  loadingLabel="Saving..."
                  onClick={handlePrimarySave}
                />
              </div>

            </div>

            {hasPlannedVolume && <div className="plan-volume-card" data-tone="workout"><WorkoutVolume title="Planned Volume" exercises={plannedVolumeExercises} /></div>}
            </div>

            <div className="exercise-panel" data-tone="library">
              <div className="search-row">
                <span className="filter-icon" aria-hidden="true"><Search size={18} /></span>
                <input
                  type="text"
                  className="exercise-search"
                  aria-label="Search exercises"
                  placeholder="Search exercises..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
                {searchQuery && <button type="button" className="search-clear" aria-label="Clear exercise search" onClick={() => setSearchQuery('')}><X size={18} aria-hidden="true" /></button>}
              </div>
              <div className="exercise-filters">
                <select aria-label="Filter by muscle group" value={muscleFilter} onChange={e => setMuscleFilter(e.target.value)}><option value="">All muscle groups</option>{muscleOptions.map(muscle => <option key={muscle} value={muscle}>{muscle}</option>)}</select>
                <select aria-label="Filter by exercise type" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}><option value="">All types</option>{typeOptions.map(type => <option key={type} value={type}>{type === 'cardio' ? 'Cardio' : 'Strength'}</option>)}</select>
                <WorkoutButton label="Clear" variant="secondary" tone="library" size="sm" disabled={!muscleFilter && !typeFilter} onClick={() => { setMuscleFilter(''); setTypeFilter(''); }} />
              </div>
              {recentExercises.length > 0 && <section className="library-section"><h3>Recently Used</h3><div className="exercise-list">{recentExercises.map(renderLibraryItem)}</div></section>}
              <section className="library-section"><h3>All Exercises</h3>{loadingExercises ? <p>Loading exercises...</p> : filteredExercises.length === 0 ? <p className="muted">No exercises match your search or filters.</p> : <div className="exercise-list">{filteredExercises.map(renderLibraryItem)}</div>}</section>
              <button type="button" className="custom-lift__trigger" onClick={() => setAddingCustom(true)}><Plus aria-hidden="true" size={18} /> Add a Custom Exercise</button>
            </div>
          </div>


        </div>
			<Drawer isOpen={importDrawerOpen} onClose={closeImportDrawer} width={560} tone="library" panelClassName="template-import-panel" contentClassName="template-import-drawer">
        <section role="dialog" aria-modal="true" aria-labelledby={showTemplateGroup ? 'template-import-group-title' : 'template-import-title'}>
          <div
            className={`template-import-drawer__track${showTemplateGroup ? ' template-import-drawer__track--group' : ''}`}
          >
            <div className="template-import-drawer__view" aria-hidden={showTemplateGroup} inert={showTemplateGroup}>
              <header className="template-import-drawer__header">
                <h2 id="template-import-title">Import a Template</h2>
              </header>
              {loadingTemplates ? (
                <p className="template-import-drawer__message">Loading templates...</p>
              ) : templatesError ? (
                <p className="template-import-drawer__message" role="alert">{templatesError}</p>
              ) : (
                <div className="template-import-drawer__list">
                  {groups?.map(group => {
                    const members = (templates ?? []).filter(template => template.group_id === group.id);
                    return (
                      <button key={group.id} type="button" className="template-import-drawer__group" onClick={event => openTemplateGroup(group.id, event.currentTarget)}>
                        <span className="template-import-drawer__copy">
                          <strong>{group.name}</strong>
                          <small>{exercisePreview(members)}</small>
                        </span>
                        <ChevronRight aria-hidden="true" size={24} />
                      </button>
                    );
                  })}
                  {Boolean(groups?.length) && ungroupedTemplates.length > 0 && (
                    <div className="template-import-drawer__divider" role="separator" />
                  )}
                  {ungroupedTemplates.map(renderImportTemplate)}
                  {groups?.length === 0 && ungroupedTemplates.length === 0 && (
                    <p className="template-import-drawer__message">No templates available yet.</p>
                  )}
                </div>
              )}
            </div>
            <div
              className="template-import-drawer__view"
              aria-hidden={!showTemplateGroup}
              inert={!showTemplateGroup}
              onTransitionEnd={event => {
                if (event.target === event.currentTarget && event.propertyName === 'transform' && !showTemplateGroup) {
                  setSelectedTemplateGroupId(null);
                }
              }}
            >
              <header className="template-import-drawer__header">
                <button ref={groupBackRef} type="button" className="template-import-drawer__back" aria-label="Back to template groups" onClick={() => setShowTemplateGroup(false)}>
                  <ChevronLeft aria-hidden="true" size={24} />
                </button>
                <h2 id="template-import-group-title">{activeGroup?.name}</h2>
              </header>
              <div className="template-import-drawer__list">
                {groupTemplates.map(renderImportTemplate)}
                {activeGroup && groupTemplates.length === 0 && (
                  <p className="template-import-drawer__message">No templates in this group.</p>
                )}
              </div>
            </div>
          </div>
        </section>
      </Drawer>
			<Drawer isOpen={addingCustom} onClose={closeCustomDrawer} width={440} tone="library">
        <div data-tone="library">
        <div className="custom-drawer__header">
          <h2>Create a custom exercise</h2>
        </div>
        <p className="custom-drawer__subtitle">
          Add a strength or cardio exercise to your library and workout.
        </p>
        <div className="custom-lift__form">
          <input
            type="text"
            placeholder="Exercise name"
            value={customName}
            onChange={e => setCustomName(e.target.value)}
          />
          <select value={customExerciseType} onChange={event => setCustomExerciseType(event.target.value as ExerciseType)}>
            <option value="strength">Strength</option>
            <option value="cardio">Cardio</option>
          </select>
          {customExerciseType === 'cardio' && (
            <>
              <label>
                <span>Default distance unit</span>
                <select
                  value={customDistanceUnit}
                  onChange={event => setCustomDistanceUnit(event.target.value as DistanceUnit)}
                >
                  {getDistanceUnitOptions(distanceSystem).map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <SwitchField
                checked={customTrackLaps}
                label="Track laps"
                onChange={setCustomTrackLaps}
              />
            </>
          )}
          <input
            type="text"
            placeholder="Target muscle"
            value={customMuscle}
            onChange={e => setCustomMuscle(e.target.value)}
          />
          <div className="custom-actions">
            <WorkoutButton label="Add" onClick={() => void addCustomExercise()} />
            <WorkoutButton label="Cancel" variant="secondary" onClick={closeCustomDrawer} />
          </div>
        </div>
        </div>
      </Drawer>
    </div>
	);
}
