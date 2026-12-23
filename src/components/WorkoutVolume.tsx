import { useId, useLayoutEffect, useRef } from 'react';
import { WorkoutExercise } from '../types/workout';
import { contrastTextOn } from '../themes/contrastText';
import '../styles/workout-volume.css';

const LABEL_HORIZONTAL_SPACE = 16;

function updateSegmentLabels(distribution: HTMLElement) {
  distribution.querySelectorAll<HTMLElement>('.workout-volume__segment').forEach(segment => {
    const label = segment.querySelector<HTMLElement>('.workout-volume__segment-label');
    if (!label) return;
    const background = window.getComputedStyle(segment).backgroundColor;
    const text = contrastTextOn(background);
    const fits = segment.clientWidth >= label.getBoundingClientRect().width + LABEL_HORIZONTAL_SPACE;
    if (text) label.style.color = text.color;
    else label.style.removeProperty('color');
    label.dataset.visible = String(Boolean(text && fits));
  });
}

interface VolumeGroup {
  name: string;
  sets: number;
  color: number;
}

interface Props {
  exercises: WorkoutExercise[];
  title?: string;
}

export function WorkoutVolume({ exercises, title = 'Workout Volume' }: Props) {
  const titleId = useId();
  const distributionRef = useRef<HTMLDivElement>(null);
  // Keep the details page's non-cardio, one-muscle-per-exercise attribution.
  const strength = exercises.filter(ex => ex.exercise?.exercise_type !== 'cardio');
  const counts = strength.reduce<Record<string, number>>((groups, ex) => {
    const muscle = ex.exercise?.target_muscle ?? 'Unknown';
    groups[muscle] = (groups[muscle] ?? 0) + ex.workout_sets.length;
    return groups;
  }, {});
  const sorted = Object.entries(counts)
    .map(([name, sets]) => ({ name: name || 'Unassigned', sets }))
    .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
  const visible = sorted.length > 6
    ? [...sorted.slice(0, 6), { name: 'Other', sets: sorted.slice(6).reduce((sum, group) => sum + group.sets, 0) }]
    : sorted;
  const groups: VolumeGroup[] = visible.map((group, index) => ({
    ...group,
    color: index + 1,
  }));
  const totalSets = sorted.reduce((sum, group) => sum + group.sets, 0);
  const maxDisplayedSets = Math.max(0, ...groups.map(group => group.sets));
  const distributionKey = groups.map(group => `${group.name}:${group.sets}`).join('|');

  useLayoutEffect(() => {
    const distribution = distributionRef.current;
    if (!distribution) return;
    const segments = Array.from(distribution.querySelectorAll<HTMLElement>('.workout-volume__segment'));
    const labels = segments.map(segment => segment.querySelector<HTMLElement>('.workout-volume__segment-label')).filter((label): label is HTMLElement => Boolean(label));
    const update = () => updateSegmentLabels(distribution);
    update();

    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    [distribution, ...segments, ...labels].forEach(element => resizeObserver?.observe(element));

    // Theme tokens can change on the root, a drawer, or another ancestor.
    const mutationObserver = new MutationObserver(update);
    let ancestor: HTMLElement | null = distribution;
    while (ancestor) {
      mutationObserver.observe(ancestor, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      ancestor = ancestor.parentElement;
    }
    segments.forEach(segment => mutationObserver.observe(segment, { attributes: true, attributeFilter: ['class', 'style', 'data-color'] }));
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', update);
    return () => {
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      fonts?.removeEventListener?.('loadingdone', update);
    };
  }, [distributionKey]);

  if (sorted.length === 0) return null;

  return <section className="workout-details__section workout-volume" aria-labelledby={titleId}>
    <header className="workout-volume__header">
      <div>
        <h2 id={titleId}>{title}</h2>
        <p className="workout-volume__meta">{exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'} · {sorted.length} muscle {sorted.length === 1 ? 'group' : 'groups'}</p>
      </div>
      <div className="workout-volume__total"><strong>{totalSets}</strong><span>Total Sets</span></div>
    </header>
    {sorted.length === 1 ?
      <div className="workout-volume__single">
        <span className="workout-volume__single-indicator" aria-hidden="true" />
        <span className="workout-volume__single-name">{groups[0].name}</span>
        <strong className="workout-volume__single-count">{groups[0].sets} {groups[0].sets === 1 ? 'set' : 'sets'}</strong>
      </div>
      : totalSets > 0 ?
      <div ref={distributionRef} className="workout-volume__distribution" role="img" aria-label={`Set distribution: ${groups.map(group => `${group.name} ${group.sets}`).join(', ')}`}>
        {groups.filter(group => group.sets > 0).map(group => <div key={group.color} className="workout-volume__segment" data-color={group.color} style={{ width: `${group.sets / totalSets * 100}%` }}><span className="workout-volume__segment-label" data-visible="false">{group.sets}</span></div>)}
      </div>
      : <p className="workout-volume__empty">{title === 'Planned Volume' ? 'Add strength sets to see planned volume.' : 'No strength sets recorded for this workout.'}</p>}
    {sorted.length > 1 && <div className="workout-volume__breakdown">
        {groups.map(group => <div className="workout-volume__row" key={group.color}>
          <span className="workout-volume__name">{group.name}</span>
          <span className="workout-volume__track"><span className="workout-volume__bar" data-color={group.color} style={{ width: `${maxDisplayedSets ? group.sets / maxDisplayedSets * 100 : 0}%` }} /></span>
          <span className="workout-volume__count">{group.sets}</span>
          <span className="workout-volume__percent">{totalSets ? Math.round(group.sets / totalSets * 100) : 0}%</span>
        </div>)}
      </div>}
  </section>;
}
