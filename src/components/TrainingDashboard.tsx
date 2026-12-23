import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { getAccountSettings } from '../services/accountService';
import { fetchTrainingBlocks } from '../services/trainingBlockService';
import { fetchAnalyticsWorkouts, WorkoutDetailSummary } from '../services/workoutService';
import { getWeekStartDateKey, getWeeklySummary } from '../utils/accountMetrics';
import { TrainingBlock } from '../utils/trainingBlocks';
import { TrainingBlocksFeature } from './TrainingBlocksFeature';
import { TrainingVolume } from './TrainingVolume';
import { WeightTrackingSection } from './WeightTrackingSection';
import '../styles/account.css';
import '../styles/dashboard.css';

export function TrainingDashboard({ children }: { children: ReactNode }) {
  const { user, userId } = useAuth();
  const settings = user ? getAccountSettings(user) : null;
  const [workouts, setWorkouts] = useState<WorkoutDetailSummary[]>([]);
  const [blocks, setBlocks] = useState<TrainingBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blocksLoading, setBlocksLoading] = useState(true);

  const refreshBlocks = useCallback(async () => {
    if (!userId) return;
    const result = await fetchTrainingBlocks(userId);
    setBlockError(result.error);
    if (!result.error) setBlocks(result.data ?? []);
    setBlocksLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let mounted = true;
    fetchAnalyticsWorkouts({ userId }).then(result => {
      if (mounted) { setWorkouts(result.data ?? []); setLoading(false); }
    });
    return () => { mounted = false; };
  }, [userId]);
  useEffect(() => { void refreshBlocks(); }, [refreshBlocks]);

  if (!userId || !settings) return <>{children}</>;
  const summary = getWeeklySummary(workouts, getWeekStartDateKey(settings.startOfWeek));
  return <><section className="dashboard-overview" aria-label="Training overview">
    <h1>{settings.firstName.trim() ? `Hello, ${settings.firstName.trim()}!` : 'Hello!'}</h1>
    <div className="dashboard-stats" aria-label="Workout summary">
      <div><span>Workouts this week</span><strong>{loading ? '…' : summary.workouts.length}</strong></div>
      <div><span>Sets this week</span><strong>{loading ? '…' : summary.strengthSets}</strong></div>
      <div><span>Cardio minutes this week</span><strong>{loading ? '…' : summary.cardioMinutes}</strong></div>
      <div className="dashboard-stats__lifetime"><span>Lifetime workouts</span><strong>{loading ? '…' : workouts.length}</strong></div>
    </div>
  </section>
  {children}
  <div className="dashboard-progress">
    {blockError && <p role="alert">Training blocks could not be loaded: {blockError}</p>}
    {blocksLoading && <p role="status">Loading training blocks…</p>}
    {!blocksLoading && !blockError && <TrainingBlocksFeature userId={userId} weightSystem={settings.weightSystem} blocks={blocks} onRefresh={refreshBlocks} workouts={workouts} entry />}
    <div className="dashboard-analytics">
      <WeightTrackingSection userId={userId} weightSystem={settings.weightSystem} theme={settings.theme} blocks={blocks} />
      <TrainingVolume workouts={workouts} startOfWeek={settings.startOfWeek} theme={settings.theme} loading={loading} />
    </div>
  </div></>;
}
