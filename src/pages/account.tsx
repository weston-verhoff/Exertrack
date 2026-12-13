import { themeChartPlugin } from '../utils/themeChartPlugin';
import { THEME_OPTIONS as GENERATED_THEME_OPTIONS } from '../themes/registry.generated';
import React, { FormEvent, PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { ArrowUp, LogOut, Pencil, Plus, Search } from 'lucide-react';
import { Drawer } from '../components/Drawer';
import { ExerciseChip } from '../components/ExerciseChip';
import { ResponsiveSegmentedControl } from '../components/ResponsiveSegmentedControl';
import { WorkoutButton } from '../components/WorkoutButton';
import { WorkoutCard } from '../components/WorkoutCard';
import {
  ChartSkeleton,
  WorkoutCardSkeletonGrid,
} from '../components/LoadingSkeletons';
import { SwitchField } from '../components/SwitchField';
import { WeightTrackingSection } from '../components/WeightTrackingSection';
import { TrainingBlocksFeature } from '../components/TrainingBlocksFeature';
import { fetchTrainingBlocks } from '../services/trainingBlockService';
import { TrainingBlock } from '../utils/trainingBlocks';
import { TagNameDialog } from '../components/TagNameDialog';
import { useAuth } from '../context/AuthContext';
import {
  AccountSettings,
  CustomExercise,
  fetchCustomExercises,
  getAccountSettings,
  updateAccountSettings,
  updateCustomExercise,
  Weekday,
} from '../services/accountService';
import {
  fetchAnalyticsWorkouts,
  fetchWorkoutOverview,
  WorkoutDetailSummary,
} from '../services/workoutService';
import { confirmAndDeleteWorkout } from '../utils/workoutActions';
import {
  getStrengthSetCount,
  getWeekStartDateKey,
  getWeeklySummary,
} from '../utils/accountMetrics';
import { applyTheme } from '../utils/theme';
import { getDistanceUnitOptions, normalizeDistanceUnit } from '../utils/unitPreferences';
import {
  aggregateChartValues,
  ChartGranularity,
  getTimeAwareEma,
} from '../utils/chartAnalytics';
import { DistanceUnit } from '../types/workout';
import { useSystemAlerts } from '../context/SystemAlertContext';
import {
  createTemplateTag,
  deleteTemplateTag,
  fetchTemplateTags,
  renameTemplateTag,
  TemplateTag,
} from '../services/templateTagService';
import '../styles/account.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const WEEKDAYS: Array<{ value: Weekday; label: string }> = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

const DISTANCE_OPTIONS: Array<{
  value: AccountSettings['distanceSystem'];
  label: string;
}> = [
  { value: 'imperial', label: 'Miles, Yards, Feet' },
  { value: 'metric', label: 'Kilometers, Meters, Centimeters' },
];

const WEIGHT_OPTIONS: Array<{
  value: AccountSettings['weightSystem'];
  label: string;
}> = [
  { value: 'imperial', label: 'Pounds (lbs) & Ounces (oz)' },
  { value: 'metric', label: 'Kilograms (kg) & Grams (g)' },
];

const THEME_OPTIONS = GENERATED_THEME_OPTIONS;

const CHART_GRANULARITY_OPTIONS: Array<{
  value: ChartGranularity;
  label: string;
}> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
];

const SECTION_LINKS = [
  { href: '#recent-workouts', label: 'Recent Workouts' },
  { href: '#training-analytics', label: 'Analytics' },
  { href: '#weight-tracking', label: 'Weight Tracking' },
  { href: '#custom-exercises', label: 'Custom Exercises' },
  { href: '#template-tags', label: 'Template Tags' },
  { href: '#account-settings', label: 'Account Settings' },
];

export default function AccountPage() {
  const { user, userId, loading: authLoading, signOut } = useAuth();
  const [workouts, setWorkouts] = useState<WorkoutDetailSummary[]>([]);
  const [trainingBlocks, setTrainingBlocks] = useState<TrainingBlock[]>([]);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blocksLoading, setBlocksLoading] = useState(true);
  const [recentWorkouts, setRecentWorkouts] = useState<any[]>([]);
  const [customExercises, setCustomExercises] = useState<CustomExercise[]>([]);
  const [templateTags, setTemplateTags] = useState<TemplateTag[]>([]);
  const [editingTemplateTag, setEditingTemplateTag] = useState<TemplateTag | null>(null);
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [newTagDialogOpen, setNewTagDialogOpen] = useState(false);
  const [settings, setSettings] = useState<AccountSettings | null>(null);
  const [selectedMuscle, setSelectedMuscle] = useState('all');
  const [chartGranularity, setChartGranularity] = useState<ChartGranularity>('daily');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingExercise, setEditingExercise] = useState<CustomExercise | null>(null);
  const [exerciseDrawerOpen, setExerciseDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<string | null>(null);
  const [exerciseStatus, setExerciseStatus] = useState<string | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarDragRef = useRef<{
    pointerX: number;
    scrollLeft: number;
    moved: boolean;
  } | null>(null);
  const suppressSidebarClickRef = useRef(false);
  const { dismissAlertGroup, showAlert } = useSystemAlerts();

  const startSidebarScroll = (event: PointerEvent<HTMLElement>) => {
    const sidebar = sidebarRef.current;
    if (!sidebar || sidebar.scrollWidth <= sidebar.clientWidth) return;
    sidebarDragRef.current = {
      pointerX: event.clientX,
      scrollLeft: sidebar.scrollLeft,
      moved: false,
    };
    sidebar.setPointerCapture(event.pointerId);
  };

  const moveSidebarScroll = (event: PointerEvent<HTMLElement>) => {
    const sidebar = sidebarRef.current;
    const dragState = sidebarDragRef.current;
    if (!sidebar || !dragState) return;
    const distance = event.clientX - dragState.pointerX;
    if (Math.abs(distance) > 4) dragState.moved = true;
    sidebar.scrollLeft = dragState.scrollLeft - distance;
  };

  const stopSidebarScroll = () => {
    suppressSidebarClickRef.current = sidebarDragRef.current?.moved ?? false;
    sidebarDragRef.current = null;
  };

  useEffect(() => {
    if (pageError) showAlert(pageError, { tone: 'error' });
  }, [pageError, showAlert]);

  useEffect(() => {
    if (!settingsStatus) return;
    const isSaving = /saving/i.test(settingsStatus);
    const isSaved = /saved/i.test(settingsStatus);
    if (!isSaving && !isSaved) {
      dismissAlertGroup('account-settings-save');
      showAlert(settingsStatus, { tone: 'error' });
      return;
    }
    showAlert(settingsStatus, {
      tone: isSaved ? 'success' : 'info',
      replaceKey: 'account-settings-save',
    });
  }, [dismissAlertGroup, settingsStatus, showAlert]);

  useEffect(() => {
    if (!exerciseStatus) return;
    const isSaving = /saving/i.test(exerciseStatus);
    const isUpdated = /updated/i.test(exerciseStatus);
    if (!isSaving && !isUpdated) {
      dismissAlertGroup('exercise-save');
      showAlert(exerciseStatus, { tone: 'error' });
      return;
    }
    showAlert(exerciseStatus, {
      tone: isUpdated ? 'success' : 'info',
      replaceKey: 'exercise-save',
    });
  }, [dismissAlertGroup, exerciseStatus, showAlert]);

  const loadAccountData = useCallback(async (currentUserId: string) => {
    setLoading(true);
    setPageError(null);

    const [analyticsResult, overviewResult, exercisesResult, tagsResult] = await Promise.all([
      fetchAnalyticsWorkouts({ userId: currentUserId }),
      fetchWorkoutOverview({ userId: currentUserId, limitCompleted: 2 }),
      fetchCustomExercises({ userId: currentUserId }),
      fetchTemplateTags(currentUserId),
    ]);

    const error = analyticsResult.error ?? overviewResult.error ?? exercisesResult.error ?? tagsResult.error;
    if (error) setPageError(error);

    setWorkouts(analyticsResult.data ?? []);
    setRecentWorkouts(overviewResult.data?.completed ?? []);
    setCustomExercises(exercisesResult.data ?? []);
    setTemplateTags(tagsResult.data ?? []);
    setLoading(false);
  }, []);

  const refreshBlocks = useCallback(async () => {
    if (!userId) return;
    const result = await fetchTrainingBlocks(userId);
    if (result.error) setBlockError(result.error);
    else { setBlockError(null); setTrainingBlocks(result.data ?? []); }
    setBlocksLoading(false);
  }, [userId]);

  useEffect(() => { void refreshBlocks(); }, [refreshBlocks]);

  useEffect(() => {
    if (user) setSettings(getAccountSettings(user));
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setLoading(false);
      return;
    }
    loadAccountData(userId);
  }, [authLoading, loadAccountData, userId]);

  const weekStart = getWeekStartDateKey(settings?.startOfWeek ?? 1);
  const weeklySummary = getWeeklySummary(workouts, weekStart);

  const muscleGroups = useMemo(
    () =>
      Array.from(
        new Set(
          workouts.flatMap(workout =>
            workout.workout_exercises
              .filter(exercise => exercise.exercise.exercise_type === 'strength')
              .map(exercise => exercise.exercise.target_muscle)
          )
        )
      ).sort(),
    [workouts]
  );

  const chartData = useMemo(() => {
    // Re-read semantic chart colors whenever the selected theme changes.
    void settings?.theme;
    const values = workouts.map(workout => {
      const setCount = workout.workout_exercises.reduce((total, exercise) => {
        if (
          selectedMuscle !== 'all' &&
          exercise.exercise.target_muscle !== selectedMuscle
        ) {
          return total;
        }
        return total + getStrengthSetCount(exercise);
      }, 0);
      return { date: workout.date, value: setCount };
    });

    const points = aggregateChartValues(
      values,
      chartGranularity,
      settings?.startOfWeek ?? 1
    );
    const setCounts = points.map(point => point.value);
    const exponentialAverage = getTimeAwareEma(points);
    const styles = getComputedStyle(document.documentElement);
    const lineColor = styles.getPropertyValue('--color-chart-series-1').trim();
    const fillColor = styles.getPropertyValue('--color-chart-series-1-fill').trim();
    const trendColor = styles.getPropertyValue('--color-chart-series-3').trim() || lineColor;

    return {
      labels: points.map(point => point.label),
      datasets: [
        {
          label: selectedMuscle === 'all' ? 'Total Sets' : `${selectedMuscle} Sets`,
          data: setCounts,
          borderColor: lineColor,
          backgroundColor: fillColor,
          fill: false,
          tension: 0.3,
          order: 2,
        },
        ...(exponentialAverage ? [{
          label: '14-day EMA',
          data: exponentialAverage,
          borderColor: trendColor,
          backgroundColor: 'transparent',
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
          cubicInterpolationMode: 'monotone' as const,
          tension: 0.35,
          order: 1,
        }] : []),
      ],
    };
  }, [chartGranularity, selectedMuscle, settings?.startOfWeek, settings?.theme, workouts]);

  const filteredExercises = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return customExercises;
    return customExercises.filter(
      exercise =>
        exercise.name.toLowerCase().includes(query) ||
        exercise.target_muscle.toLowerCase().includes(query)
    );
  }, [customExercises, searchQuery]);

  const saveSettings = async (nextSettings: AccountSettings) => {
    if (!user) return;
    setSettings(nextSettings);
    setSettingsStatus('Saving...');
    const { error } = await updateAccountSettings({
      settings: nextSettings,
      currentMetadata: user.user_metadata ?? {},
    });
    if (error) {
      setSettingsStatus(error);
      return;
    }
    applyTheme(nextSettings.theme, { animate: true });
    setSettings({ ...nextSettings });
    setSettingsStatus('Settings saved.');
  };

  const updateSetting = <K extends keyof AccountSettings>(
    key: K,
    value: AccountSettings[K]
  ) => {
    if (!settings) return;
    saveSettings({ ...settings, [key]: value });
  };

  const closeTagDialog = () => {
    setTagDialogOpen(false);
    setEditingTemplateTag(null);
  };

  const handleTagRename = async (name: string) => {
    if (!editingTemplateTag || !userId) return 'Unable to rename this tag.';
    const result = await renameTemplateTag({ id: editingTemplateTag.id, name, userId });
    if (result.error || !result.data) return result.error ?? 'Failed to rename template tag.';
    setTemplateTags(current => current
      .map(tag => tag.id === result.data!.id ? result.data! : tag)
      .sort((a, b) => a.name.localeCompare(b.name))
    );
    showAlert('Template tag renamed.', { tone: 'success' });
    closeTagDialog();
    return null;
  };

  const handleTagCreate = async (name: string) => {
    if (!userId) return 'Unable to create this tag.';
    const result = await createTemplateTag({ name, userId });
    if (result.error || !result.data) return result.error ?? 'Failed to create template tag.';
    setTemplateTags(current => [...current, result.data!].sort((a, b) => a.name.localeCompare(b.name)));
    showAlert('Template tag created.', { tone: 'success' });
    setNewTagDialogOpen(false);
    return null;
  };

  const handleTagDelete = async () => {
    if (!editingTemplateTag || !userId) return 'Unable to delete this tag.';
    const result = await deleteTemplateTag({ id: editingTemplateTag.id, userId });
    if (result.error) return result.error;
    setTemplateTags(current => current.filter(tag => tag.id !== editingTemplateTag.id));
    showAlert('Template tag deleted.', { tone: 'success' });
    closeTagDialog();
    return null;
  };

  const handleExerciseSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingExercise || !userId || !settings) return;
    if (!editingExercise.name.trim() || !editingExercise.target_muscle.trim()) {
      setExerciseStatus('Name and target muscle are required.');
      return;
    }

    const normalizedExercise = {
      ...editingExercise,
      default_distance_unit:
        editingExercise.exercise_type === 'cardio'
          ? normalizeDistanceUnit(editingExercise.default_distance_unit, settings.distanceSystem)
          : null,
      track_laps:
        editingExercise.exercise_type === 'cardio' && editingExercise.track_laps,
    };

    setExerciseStatus('Saving...');
    const { data, error } = await updateCustomExercise({
      exercise: normalizedExercise,
      userId,
    });
    if (error || !data) {
      setExerciseStatus(error ?? 'Failed to update custom exercise.');
      return;
    }

    setCustomExercises(current =>
      current
        .map(exercise => (exercise.id === data.id ? data : exercise))
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    setEditingExercise(data);
    setExerciseDrawerOpen(false);
    setExerciseStatus('Exercise updated.');
  };

  const openExerciseDrawer = (exercise: CustomExercise) => {
    const distanceSystem = settings?.distanceSystem ?? 'imperial';
    setEditingExercise({
      ...exercise,
      default_distance_unit:
        exercise.exercise_type === 'cardio'
          ? normalizeDistanceUnit(exercise.default_distance_unit, distanceSystem)
          : null,
    });
    setExerciseStatus(null);
    setExerciseDrawerOpen(true);
  };

  const closeExerciseDrawer = () => {
    setExerciseDrawerOpen(false);
    setExerciseStatus(null);
  };

  const deleteRecentWorkout = async (workoutId: string) => {
    if (!userId) return;
    const { deleted, error } = await confirmAndDeleteWorkout({
      workoutId,
      userId,
      confirmationMessage: 'Delete this workout permanently?',
    });
    if (error) {
      setPageError(error);
      return;
    }
    if (deleted) {
      setRecentWorkouts(current => current.filter(workout => workout.id !== workoutId));
      setWorkouts(current => current.filter(workout => workout.id !== workoutId));
    }
  };

  if (!settings) return <p className="account-loading">Loading account...</p>;

  const firstName = settings.firstName.trim();

  return (
    <div id="account-top" className="account-page global-header-offset">
      <section
        className="account-hero page-hero-surface"
        aria-labelledby="account-greeting"
      >
        <h1 id="account-greeting">{firstName ? `Hello, ${firstName}!` : 'Hello!'}</h1>
        <div className="account-stat-grid" aria-label="Workout summary" role="group">
          <article className="account-stat-card" data-tone="workout">
            <span>Lifetime Workouts</span>
            <strong>{workouts.length}</strong>
          </article>
          <article className="account-stat-card" data-tone="workout">
            <span>Sets This Week</span>
            <strong>{weeklySummary.strengthSets}</strong>
          </article>
          <article className="account-stat-card" data-tone="workout">
            <span>Workouts This Week</span>
            <strong>{weeklySummary.workouts.length}</strong>
          </article>
          <article className="account-stat-card" data-tone="workout">
            <span>Cardio Minutes This Week</span>
            <strong>{weeklySummary.cardioMinutes}</strong>
          </article>
        </div>
      </section>

      <div className="account-shell">
        <aside
          aria-label="Account page navigation"
          className="account-sidebar color-context color-context--raised"
          onClickCapture={event => {
            if (!suppressSidebarClickRef.current) return;
            event.preventDefault();
            event.stopPropagation();
            suppressSidebarClickRef.current = false;
          }}
          onPointerCancel={stopSidebarScroll}
          onPointerDown={startSidebarScroll}
          onPointerMove={moveSidebarScroll}
          onPointerUp={stopSidebarScroll}
          ref={sidebarRef}
        >
          <nav>
            {SECTION_LINKS.map(link => (
              <a key={link.href} href={link.href}>{link.label}</a>
            ))}
          </nav>
          <div className="account-sidebar__actions">
            <a
              className="account-sidebar__top"
              href="#account-top"
              onClick={event => {
                event.preventDefault();
                document.getElementById('account-top')?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'start',
                });
              }}
            >
              <ArrowUp aria-hidden="true" size={18} /> Back to top
            </a>
            <WorkoutButton label="Sign Out" variant="secondary" onClick={() => void signOut()} />
          </div>
        </aside>

        <main className="account-content">
          {blockError && <section className="account-section" role="alert">Training blocks could not be loaded: {blockError}</section>}
          {userId && blocksLoading && <section className="account-section" role="status">Loading training blocks…</section>}
          {userId && !blocksLoading && !blockError && <TrainingBlocksFeature userId={userId} weightSystem={settings.weightSystem} blocks={trainingBlocks} onRefresh={refreshBlocks} workouts={workouts} entry />}
          <section id="recent-workouts" className="account-section">
            <h2>Recent Workouts</h2>
            {loading ? (
              <WorkoutCardSkeletonGrid rows={1} label="Loading recent workouts" />
            ) : recentWorkouts.length ? (
              <div className="account-recent-grid">
                {recentWorkouts.map((workout) => (
                  <WorkoutCard
                    key={workout.id}
                    workout={workout}
                    tone="workout"
                    variant="past-workout"
                    onDelete={deleteRecentWorkout}
                    onStatusChange={(id, status) =>
                      setRecentWorkouts(current =>
                        current.map(item => (item.id === id ? { ...item, status } : item))
                      )
                    }
                    onWorkoutUpdated={updated =>
                      setRecentWorkouts(current =>
                        current.map(item => (item.id === updated.id ? updated : item))
                      )
                    }
                  />
                ))}
              </div>
            ) : (
              <p>No completed workouts yet.</p>
            )}
          </section>

          <section id="training-analytics" className="account-section">
            <div className="account-section__heading">
              <h2>Analytics</h2>
              <div className="account-analytics-controls">
                <label>
                  <span>Muscle group</span>
                  <select value={selectedMuscle} onChange={event => setSelectedMuscle(event.target.value)}>
                    <option value="all">All muscles</option>
                    {muscleGroups.map(muscle => <option key={muscle} value={muscle}>{muscle}</option>)}
                  </select>
                </label>
                <fieldset className="account-chart-period">
                  <legend>Group by</legend>
                  <ResponsiveSegmentedControl
                    options={CHART_GRANULARITY_OPTIONS}
                    value={chartGranularity}
                    onChange={setChartGranularity}
                  />
                </fieldset>
              </div>
            </div>
            <div className="account-chart color-context color-context--raised" data-tone="workout" aria-label="Strength sets chart" role="group">
              {loading ? (
                <ChartSkeleton />
              ) : workouts.length ? (
                <Line plugins={[themeChartPlugin]}
                  data={chartData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: true } },
                    scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  }}
                />
              ) : (
                <p>No completed workout data yet.</p>
              )}
            </div>
          </section>

          {userId && (
            <WeightTrackingSection
              userId={userId}
              weightSystem={settings.weightSystem}
              theme={settings.theme}
              blocks={trainingBlocks}
            />
          )}

          <section id="custom-exercises" className="account-section">
            <h2>Custom Exercises</h2>
            <label className="account-search" data-tone="library">
              <Search aria-hidden="true" size={18} />
              <span className="sr-only">Search custom exercises</span>
              <input
                type="search"
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                placeholder="Search by exercise or muscle group"
              />
            </label>

            <div className="exercise-chip-list">
              {filteredExercises.map((exercise) => (
                <ExerciseChip
                  key={exercise.id}
                  tone="library"
                  name={exercise.name}
                  meta={exercise.target_muscle}
                  icon={<Pencil aria-hidden="true" size={18} />}
                  ariaLabel={`Edit ${exercise.name}`}
                  onClick={() => openExerciseDrawer(exercise)}
                />
              ))}
            </div>
            {!loading && filteredExercises.length === 0 && (
              <p>{searchQuery ? 'No custom exercises match your search.' : 'No custom exercises yet.'}</p>
            )}
          </section>

          <section id="template-tags" className="account-section">
            <h2>Template Tags</h2>
            <p className="account-section__intro">
              Rename or delete the reusable tags shown on your templates.
            </p>
            <div className={`account-tag-list${templateTags.length === 0 ? ' account-tag-list--empty' : ''}`}>
              {templateTags.map(tag => (
                <button
                  aria-label={`Edit ${tag.name}`}
                  className="account-tag"
                  data-tone="library"
                  key={tag.id}
                  onClick={() => {
                    setEditingTemplateTag(tag);
                    setTagDialogOpen(true);
                  }}
                  type="button"
                >
                  <Pencil aria-hidden="true" size={16} />
                  <span>{tag.name}</span>
                </button>
              ))}
              <div className="account-tag-add">
                <WorkoutButton
                  label="Add Tags"
                  icon={<Plus size={18} />}
                  variant="secondary"
                  tone="library"
                  onClick={() => setNewTagDialogOpen(true)}
                />
              </div>
            </div>
          </section>

          <section id="account-settings" className="account-section account-settings">
            <h2>Account Settings</h2>
            <div className="account-name-grid">
              <label>
                <span>First Name</span>
                <input
                  value={settings.firstName}
                  onChange={event => setSettings({ ...settings, firstName: event.target.value })}
                  onBlur={() => saveSettings(settings)}
                />
              </label>
              <label>
                <span>Last Name</span>
                <input
                  value={settings.lastName}
                  onChange={event => setSettings({ ...settings, lastName: event.target.value })}
                  onBlur={() => saveSettings(settings)}
                />
              </label>
            </div>

            <fieldset data-tone="selection">
              <legend>Start of Week</legend>
              <ResponsiveSegmentedControl
                options={WEEKDAYS}
                value={settings.startOfWeek}
                onChange={value => updateSetting('startOfWeek', value)}
              />
            </fieldset>

            <fieldset data-tone="selection">
              <legend>Preferred Distance</legend>
              <ResponsiveSegmentedControl
                options={DISTANCE_OPTIONS}
                value={settings.distanceSystem}
                onChange={value => updateSetting('distanceSystem', value)}
              />
            </fieldset>

            <fieldset data-tone="selection">
              <legend>Preferred Weights</legend>
              <ResponsiveSegmentedControl
                options={WEIGHT_OPTIONS}
                value={settings.weightSystem}
                onChange={value => updateSetting('weightSystem', value)}
              />
            </fieldset>

            <fieldset data-tone="selection">
              <legend>Color Theme</legend>
              <ResponsiveSegmentedControl
                options={THEME_OPTIONS}
                value={settings.theme}
                onChange={value => updateSetting('theme', value)}
              />
            </fieldset>
          </section>
          <div className="account-page__sign-out">
            <WorkoutButton
              label="Sign Out"
              icon={<LogOut size={18} />}
              intent="danger"
              variant="secondary"
              size="lg"
              onClick={() => { void signOut(); }}
            />
          </div>
        </main>
      </div>

      {editingExercise && (
        <Drawer
          isOpen={exerciseDrawerOpen}
          onClose={closeExerciseDrawer}
          width={440}
          tone="library"
        >
          <form className="exercise-editor exercise-editor--drawer" data-tone="library" onSubmit={handleExerciseSave}>
            <div className="exercise-editor__header">
              <h2>Edit custom exercise</h2>
              <p>Update how this exercise appears throughout your workouts.</p>
            </div>
            <label>
              <span>Name</span>
              <input
                value={editingExercise.name}
                onChange={event => setEditingExercise({ ...editingExercise, name: event.target.value })}
              />
            </label>
            <label>
              <span>Target muscle</span>
              <input
                value={editingExercise.target_muscle}
                onChange={event => setEditingExercise({ ...editingExercise, target_muscle: event.target.value })}
              />
            </label>
            <label>
              <span>Exercise type</span>
              <select
                value={editingExercise.exercise_type}
                onChange={event =>
                  setEditingExercise({
                    ...editingExercise,
                    exercise_type: event.target.value as 'strength' | 'cardio',
                    default_distance_unit:
                      event.target.value === 'cardio'
                        ? normalizeDistanceUnit(
                            editingExercise.default_distance_unit,
                            settings.distanceSystem
                          )
                        : null,
                    track_laps:
                      event.target.value === 'cardio' && editingExercise.track_laps,
                  })
                }
              >
                <option value="strength">Strength</option>
                <option value="cardio">Cardio</option>
              </select>
            </label>
            {editingExercise.exercise_type === 'cardio' && (
              <>
                <label>
                  <span>Default distance unit</span>
                  <select
                    value={normalizeDistanceUnit(
                      editingExercise.default_distance_unit,
                      settings.distanceSystem
                    )}
                    onChange={event =>
                      setEditingExercise({
                        ...editingExercise,
                        default_distance_unit: event.target.value as DistanceUnit,
                      })
                    }
                  >
                    {getDistanceUnitOptions(settings.distanceSystem).map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <SwitchField
                  checked={editingExercise.track_laps}
                  label="Track laps"
                  onChange={trackLaps =>
                    setEditingExercise({
                      ...editingExercise,
                      track_laps: trackLaps,
                    })
                  }
                />
              </>
            )}
            <div className="exercise-editor__actions">
              <WorkoutButton label="Save Exercise" type="submit" />
              <WorkoutButton label="Cancel" variant="secondary" onClick={closeExerciseDrawer} />
            </div>
          </form>
        </Drawer>
      )}

      {editingTemplateTag && (
        <TagNameDialog
          isOpen={tagDialogOpen}
          initialValue={editingTemplateTag.name}
          title="Edit template tag"
          deleteConfirmation={`Delete “${editingTemplateTag.name}”? It will be removed from every template.`}
          onCancel={closeTagDialog}
          onDelete={handleTagDelete}
          onSave={handleTagRename}
        />
      )}

      <TagNameDialog
        isOpen={newTagDialogOpen}
        title="Create a new tag"
        onCancel={() => setNewTagDialogOpen(false)}
        onSave={handleTagCreate}
      />
    </div>
  );
}
