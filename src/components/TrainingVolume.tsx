import { useMemo, useState } from 'react';
import { CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Title, Tooltip } from 'chart.js';
import { Line } from 'react-chartjs-2';
import { ResponsiveSegmentedControl } from './ResponsiveSegmentedControl';
import { ChartSkeleton } from './LoadingSkeletons';
import { WorkoutDetailSummary } from '../services/workoutService';
import { Weekday } from '../services/accountService';
import { getStrengthSetCount } from '../utils/accountMetrics';
import { aggregateChartValues, ChartGranularity, getTimeAwareEma } from '../utils/chartAnalytics';
import { themeChartPlugin } from '../utils/themeChartPlugin';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

export function TrainingVolume({ workouts, startOfWeek, theme, loading }: {
  workouts: WorkoutDetailSummary[]; startOfWeek: Weekday; theme: string; loading: boolean;
}) {
  const [selectedMuscle, setSelectedMuscle] = useState('all');
  const [granularity, setGranularity] = useState<ChartGranularity>('weekly');
  const muscleGroups = useMemo(() => Array.from(new Set(workouts.flatMap(workout =>
    workout.workout_exercises.filter(exercise => exercise.exercise.exercise_type === 'strength')
      .map(exercise => exercise.exercise.target_muscle)
  ))).sort(), [workouts]);
  const chartData = useMemo(() => {
    void theme;
    const values = workouts.map(workout => ({
      date: workout.date,
      value: workout.workout_exercises.reduce((total, exercise) =>
        selectedMuscle !== 'all' && exercise.exercise.target_muscle !== selectedMuscle
          ? total : total + getStrengthSetCount(exercise), 0),
    }));
    const points = aggregateChartValues(values, granularity, startOfWeek);
    const average = getTimeAwareEma(points);
    const styles = getComputedStyle(document.documentElement);
    const lineColor = styles.getPropertyValue('--color-chart-series-1').trim();
    const fillColor = styles.getPropertyValue('--color-chart-series-1-fill').trim();
    const trendColor = styles.getPropertyValue('--color-chart-series-3').trim() || lineColor;
    return {
      labels: points.map(point => point.label),
      datasets: [
        { label: selectedMuscle === 'all' ? 'Total Sets' : `${selectedMuscle} Sets`, data: points.map(point => point.value), borderColor: lineColor, backgroundColor: fillColor, fill: false, tension: 0.3, order: 2 },
        ...(average ? [{ label: '14-day EMA', data: average, borderColor: trendColor, backgroundColor: 'transparent', pointRadius: 0, pointHoverRadius: 0, fill: false, cubicInterpolationMode: 'monotone' as const, tension: 0.35, order: 1 }] : []),
      ],
    };
  }, [granularity, selectedMuscle, startOfWeek, theme, workouts]);

  return <section id="training-volume" className="account-section training-volume">
    <h2>Training Volume</h2>
    <div className="account-chart color-context color-context--raised" data-tone="workout" aria-label="Strength sets chart" role="group">
      <div className="account-analytics-controls">
        <select aria-label="Muscle group" value={selectedMuscle} onChange={event => setSelectedMuscle(event.target.value)}>
          <option value="all">All muscles</option>
          {muscleGroups.map(muscle => <option key={muscle} value={muscle}>{muscle}</option>)}
        </select>
        <fieldset className="account-chart-period" aria-label="Group by">
          <ResponsiveSegmentedControl options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }]} value={granularity} onChange={setGranularity} />
        </fieldset>
      </div>
      <div className="account-chart__plot">
        {loading ? <ChartSkeleton /> : workouts.length ? <Line plugins={[themeChartPlugin]} data={chartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { maxTicksLimit: 8, maxRotation: 0 } } } }} /> : <p>No completed workout data yet.</p>}
      </div>
    </div>
  </section>;
}
