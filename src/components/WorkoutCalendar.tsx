import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, GripVertical, MoreHorizontal, Plus } from 'lucide-react';
import { CollisionDetection, DndContext, DragEndEvent, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { fetchWorkoutsInDateRange, WorkoutWithTemplate } from '../services/workoutService';
import { useAuth } from '../context/AuthContext';
import { Workout } from '../types/workout';
import { WorkoutDetailsDrawer } from './WorkoutDetailsDrawer';
import { BulkDeleteDialog } from './BulkDeleteDialog';
import { WorkoutButton } from './WorkoutButton';
import { Drawer } from './Drawer';
import { TrainingBlocksFeature } from './TrainingBlocksFeature';
import { fetchTrainingBlocks } from '../services/trainingBlockService';
import { TrainingBlock, blockStatus, effectiveEnd } from '../utils/trainingBlocks';
import { getAccountSettings } from '../services/accountService';
import '../styles/workout-calendar.css';

interface Props {
  initialWorkouts: WorkoutWithTemplate[];
  onDelete: (id: string) => void;
  onStatusChange: (id: string, status: string) => void;
  onWorkoutUpdated: (workout: Workout) => void;
  onExportSelected: (ids: string[]) => Promise<void>;
  onDeleteSelected: (ids: string[]) => Promise<string[]>;
  onMoveSelected: (updates: Array<{ id: string; date: string }>) => Promise<Array<{ id: string; date: string }>>;
  onPlanWorkout?: (date: string) => void;
  onImport?: () => void;
  onExport?: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const calendarCollisionDetection: CollisionDetection = args =>
  args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args);

const toDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const dateKeyToUtc = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

export const getMovedWorkoutDates = (workouts: Array<{ id: string; date: string }>, firstNewDate: string) => {
  const firstDate = Math.min(...workouts.map(workout => dateKeyToUtc(workout.date)));
  const destination = dateKeyToUtc(firstNewDate);
  return workouts.map(workout => ({
    id: workout.id,
    date: new Date(destination + dateKeyToUtc(workout.date) - firstDate).toISOString().slice(0, 10),
  }));
};

export const getCalendarDays = (month: Date, startOfWeek = 0) => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const start = new Date(first);
  start.setDate(first.getDate() - (first.getDay() - startOfWeek + 7) % 7);
  const end = new Date(last);
  end.setDate(last.getDate() + (6 - (last.getDay() - startOfWeek + 7) % 7));

  const days: Date[] = [];
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    days.push(new Date(cursor));
  }
  return days;
};

export const getBlockBannerSpans = (days: Date[], blocks: TrainingBlock[]) => {
  const keys = days.map(toDateKey);
  const result: Array<{ block: TrainingBlock; start: number; length: number; week: number; continuesBefore: boolean; continuesAfter: boolean }> = [];
  for (let week = 0; week < keys.length / 7; week += 1) {
    const first = week * 7;
    blocks.forEach(block => {
      const end = effectiveEnd(block);
      const start = keys.slice(first, first + 7).findIndex(key => key >= block.start_date && key <= end);
      if (start < 0) return;
      let length = 0;
      while (start + length < 7 && keys[first + start + length] <= end) length += 1;
      const spanStart = keys[first + start];
      const spanEnd = keys[first + start + length - 1];
      result.push({ block, start, length, week, continuesBefore: block.start_date < spanStart, continuesAfter: end > spanEnd });
    });
  }
  return result;
};

const getCalendarRange = (month: Date, startOfWeek: number) => {
  const days = getCalendarDays(month, startOfWeek);
  return {
    startDate: toDateKey(days[0]),
    endDate: toDateKey(days[days.length - 1]),
  };
};

const getWorkoutExerciseNames = (workout: WorkoutWithTemplate) =>
  workout.workout_exercises
    .slice()
    .sort((a, b) => a.order - b.order)
    .map(item => item.exercise?.name)
    .filter((name): name is string => Boolean(name))
    .slice(0, 3);

const getWorkoutLabelParts = (workout: WorkoutWithTemplate) => {
  if (workout.template?.name?.trim()) return { name: workout.template.name, remaining: 0 };
  const firstExercise = getWorkoutExerciseNames(workout)[0];
  return {
    name: firstExercise ?? 'Workout',
    remaining: firstExercise ? Math.max(0, workout.workout_exercises.length - 1) : 0,
  };
};

const getWorkoutLabel = (workout: WorkoutWithTemplate) => {
  const { name, remaining } = getWorkoutLabelParts(workout);
  return remaining ? `${name} +${remaining}` : name;
};

const getWorkoutStatus = (status?: string) =>
  status === 'completed' ? 'Completed' : status === 'in_progress' ? 'In progress' : 'Scheduled';

function WorkoutDragHandle({ workout, surface, disabled }: {
  workout: WorkoutWithTemplate;
  surface: 'calendar' | 'agenda';
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${surface}:${workout.id}`,
    data: { workoutId: workout.id },
    disabled,
  });
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      className={`workout-calendar__drag-handle${isDragging ? ' workout-calendar__drag-handle--dragging' : ''}`}
      aria-label={`Drag ${getWorkoutLabel(workout)} to another day`}
      title="Drag to a calendar day"
      disabled={disabled}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
    >
      <GripVertical aria-hidden="true" size={17} />
    </button>
  );
}

function CalendarDropDay({ dateKey, className, enabled, children, column, row }: {
  dateKey: string;
  className: string;
  enabled: boolean;
  children: ReactNode;
  column: number;
  row: number;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `date:${dateKey}`,
    data: { dateKey },
    disabled: !enabled,
  });
  return <div ref={setNodeRef} style={{ gridColumn: column, gridRow: row }} className={`${className}${isOver ? ' workout-calendar__day--drop-target' : ''}`}>{children}</div>;
}

export function WorkoutCalendar({
  initialWorkouts,
  onDelete,
  onStatusChange,
  onWorkoutUpdated,
  onExportSelected,
  onDeleteSelected,
  onMoveSelected,
  onPlanWorkout,
  onImport,
  onExport,
}: Props) {
  const { userId, user } = useAuth();
  const startOfWeek = user ? getAccountSettings(user).startOfWeek : 0;
  const monthInputRef = useRef<HTMLInputElement>(null);
  const overflowRef = useRef<HTMLDetailsElement>(null);
  const [trainingBlocks, setTrainingBlocks] = useState<TrainingBlock[]>([]);
  const [blockLoadError, setBlockLoadError] = useState<string | null>(null);
  const [openBlockId, setOpenBlockId] = useState<string | null>(null);
  const refreshBlocks = useCallback(async () => {
    if (!userId) return;
    const result = await fetchTrainingBlocks(userId);
    if (result.error) setBlockLoadError(result.error);
    else { setBlockLoadError(null); setTrainingBlocks(result.data ?? []); }
  }, [userId]);
  useEffect(() => { void refreshBlocks(); }, [refreshBlocks]);
  const [month, setMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [workouts, setWorkouts] = useState<WorkoutWithTemplate[]>(initialWorkouts);
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutWithTemplate | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedWorkouts, setSelectedWorkouts] = useState<Map<string, WorkoutWithTemplate>>(new Map());
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showMoveDrawer, setShowMoveDrawer] = useState(false);
  const [moveDate, setMoveDate] = useState('');
  const [selectionBusy, setSelectionBusy] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const { startDate, endDate } = getCalendarRange(month, startOfWeek);

    setLoading(true);
    setLoadError(false);
    void fetchWorkoutsInDateRange({ userId, startDate, endDate }).then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setLoadError(true);
      } else {
        setWorkouts(data);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [month, userId, startOfWeek]);

  const days = useMemo(() => getCalendarDays(month, startOfWeek), [month, startOfWeek]);
  const workoutsByDate = useMemo(() => {
    const grouped = new Map<string, WorkoutWithTemplate[]>();
    workouts.forEach(workout => {
      const existing = grouped.get(workout.date) ?? [];
      grouped.set(workout.date, [...existing, workout]);
    });
    return grouped;
  }, [workouts]);

  const updateWorkout = (updatedWorkout: Workout) => {
    setWorkouts(current =>
      current.map(workout => workout.id === updatedWorkout.id ? { ...workout, ...updatedWorkout } : workout)
    );
    setSelectedWorkout(current =>
      current?.id === updatedWorkout.id ? { ...current, ...updatedWorkout } : current
    );
    onWorkoutUpdated(updatedWorkout);
  };

  const toggleWorkoutSelection = (workout: WorkoutWithTemplate) => {
    setSelectedWorkouts(current => {
      const next = new Map(current);
      if (next.has(workout.id)) next.delete(workout.id);
      else next.set(workout.id, workout);
      return next;
    });
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedWorkouts(new Map());
  };

  const exportSelection = async () => {
    if (selectionBusy || selectedWorkouts.size === 0) return;
    setSelectionBusy(true);
    await onExportSelected(Array.from(selectedWorkouts.keys()));
    setSelectionBusy(false);
  };

  const deleteSelection = async () => {
    if (selectionBusy || selectedWorkouts.size === 0) return false;
    setSelectionBusy(true);
    const deletedIds = await onDeleteSelected(Array.from(selectedWorkouts.keys()));
    setSelectionBusy(false);
    if (deletedIds.length === 0) return false;
    const deletedSet = new Set(deletedIds);
    setWorkouts(current => current.filter(workout => !deletedSet.has(workout.id)));
    setSelectedWorkouts(current => new Map(Array.from(current).filter(([id]) => !deletedSet.has(id))));
    setShowDeleteDialog(false);
    if (deletedIds.length === selectedWorkouts.size) cancelSelection();
    return true;
  };

  const moveSelection = async () => {
    if (selectionBusy || selectedWorkouts.size === 0 || !moveDate) return;
    setSelectionBusy(true);
    try {
      const updates = getMovedWorkoutDates(Array.from(selectedWorkouts.values()), moveDate);
      const moved = await onMoveSelected(updates);
      if (moved.length === 0) return;
      const movedDates = new Map(moved.map(({ id, date }) => [id, date]));
      setWorkouts(current => {
        const visible = current.map(workout => {
          const date = movedDates.get(workout.id);
          return date ? { ...workout, date } : workout;
        });
        const visibleIds = new Set(visible.map(workout => workout.id));
        const movedFromOtherMonths = Array.from(selectedWorkouts.values())
          .filter(workout => movedDates.has(workout.id) && !visibleIds.has(workout.id))
          .map(workout => ({ ...workout, date: movedDates.get(workout.id)! }));
        return [...visible, ...movedFromOtherMonths];
      });
      setSelectedWorkouts(current => new Map(Array.from(current).filter(([id]) => !movedDates.has(id))));
      setShowMoveDrawer(false);
      if (moved.length === selectedWorkouts.size) {
        cancelSelection();
        const destination = new Date(`${moveDate}T12:00:00`);
        if (destination.getFullYear() !== month.getFullYear() || destination.getMonth() !== month.getMonth()) {
          setMonth(new Date(destination.getFullYear(), destination.getMonth(), 1));
        }
        setSelectedDate(moveDate);
      }
    } finally {
      setSelectionBusy(false);
    }
  };

  const moveIndividualWorkout = async ({ active, over }: DragEndEvent) => {
    const workoutId = active.data.current?.workoutId;
    const dateKey = over?.data.current?.dateKey;
    if (!selectionMode || selectionBusy || typeof workoutId !== 'string' || typeof dateKey !== 'string') return;
    const workout = workouts.find(item => item.id === workoutId);
    if (!workout || workout.date === dateKey) return;

    setSelectionBusy(true);
    try {
      const moved = await onMoveSelected([{ id: workoutId, date: dateKey }]);
      const newDate = moved.find(item => item.id === workoutId)?.date;
      if (!newDate) return;
      setWorkouts(current => current.map(item => item.id === workoutId ? { ...item, date: newDate } : item));
      setSelectedWorkouts(current => {
        if (!current.has(workoutId)) return current;
        const next = new Map(current);
        next.set(workoutId, { ...next.get(workoutId)!, date: newDate });
        return next;
      });
      setSelectedDate(newDate);
      const destination = new Date(`${newDate}T12:00:00`);
      if (destination.getFullYear() !== month.getFullYear() || destination.getMonth() !== month.getMonth()) {
        setMonth(new Date(destination.getFullYear(), destination.getMonth(), 1));
      }
    } finally {
      setSelectionBusy(false);
    }
  };

  const changeMonth = (offset: number) => {
    setMonth(current => {
      const nextMonth = new Date(current.getFullYear(), current.getMonth() + offset, 1);
      setSelectedDate(toDateKey(nextMonth));
      return nextMonth;
    });
  };

  const todayKey = toDateKey(new Date());
  const bannerSpans = getBlockBannerSpans(days, trainingBlocks);
  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(month);
  const selectedDateWorkouts = workoutsByDate.get(selectedDate) ?? [];
  const selectedDateLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date(`${selectedDate}T12:00:00`));

  return (
    <DndContext sensors={sensors} collisionDetection={calendarCollisionDetection} onDragEnd={event => void moveIndividualWorkout(event)}>
    <section className="workout-calendar" data-tone="workout" aria-labelledby="workout-calendar-title">
      <div className="workout-calendar__toolbar">
        <div className="workout-calendar__navigation">
          <button type="button" className="workout-calendar__nav-button" onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft aria-hidden="true" size={19} /></button>
          <h2 id="workout-calendar-title">
            <button type="button" className="workout-calendar__month-button" onClick={() => {
              const input = monthInputRef.current;
              if (!input) return;
              if (typeof input.showPicker === 'function') {
                try { input.showPicker(); return; } catch { /* Focus the native control when a picker is unavailable. */ }
              }
              input.focus();
              input.click();
            }}>{monthLabel}</button>
          </h2>
          <input ref={monthInputRef} className="workout-calendar__month-input" type="month" aria-label="Choose month and year" value={`${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`} onChange={event => {
            if (!/^\d{4}-\d{2}$/.test(event.target.value)) return;
            const [year, monthNumber] = event.target.value.split('-').map(Number);
            setMonth(new Date(year, monthNumber - 1, 1));
            setSelectedDate(`${event.target.value}-01`);
          }} />
          <button type="button" className="workout-calendar__nav-button" onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight aria-hidden="true" size={19} /></button>
        </div>
        <div className="workout-calendar__toolbar-actions">
          <button type="button" className="workout-calendar__today" onClick={() => {
            const today = new Date();
            setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
            setSelectedDate(toDateKey(today));
          }}>Today</button>
          <button type="button" className="workout-calendar__plan" onClick={() => onPlanWorkout?.(selectedDate)}><Plus aria-hidden="true" size={16} />Plan a Workout</button>
          {selectionMode ? (
            <div className="workout-calendar__selection-actions" aria-label="Selected workout actions" role="group">
              <span>{selectedWorkouts.size} selected</span>
              <WorkoutButton label="Export" loading={selectionBusy} loadingLabel="Working…" disabled={selectedWorkouts.size === 0} size="sm" onClick={() => void exportSelection()} />
              <WorkoutButton label="Move" disabled={selectedWorkouts.size === 0 || selectionBusy} size="sm" onClick={() => {
                setMoveDate(Array.from(selectedWorkouts.values()).map(workout => workout.date).sort()[0]);
                setShowMoveDrawer(true);
              }} />
              <WorkoutButton label="Done" variant="quiet" disabled={selectionBusy} size="sm" onClick={cancelSelection} />
              <WorkoutButton label="Delete" variant="secondary" intent="danger" disabled={selectedWorkouts.size === 0 || selectionBusy} size="sm" onClick={() => setShowDeleteDialog(true)} />
            </div>
          ) : (
            <details className="workout-calendar__overflow" ref={overflowRef}>
              <summary aria-label="More calendar actions" title="More calendar actions"><MoreHorizontal aria-hidden="true" size={20} /></summary>
              <div className="workout-calendar__overflow-menu">
                <button type="button" onClick={() => { overflowRef.current?.removeAttribute('open'); onImport?.(); }} disabled={!userId}>Import</button>
                <button type="button" onClick={() => { overflowRef.current?.removeAttribute('open'); onExport?.(); }}>Export</button>
                <button type="button" onClick={() => { overflowRef.current?.removeAttribute('open'); setSelectionMode(true); }}>Select Workouts</button>
              </div>
            </details>
          )}
        </div>
      </div>
      <div className="workout-calendar__scroll">
        <div className="workout-calendar__grid" aria-label={`${monthLabel} workout calendar`} role="group">
          {Array.from({ length: 7 }, (_, index) => WEEKDAYS[(index + startOfWeek) % 7]).map((day, index) => (
            <div className="workout-calendar__weekday" style={{ gridColumn: index + 1, gridRow: 1 }} key={day}>{day}</div>
          ))}
          {days.map((day, index) => {
            const dateKey = toDateKey(day);
            const dayWorkouts = workoutsByDate.get(dateKey) ?? [];
            const isOutsideMonth = day.getMonth() !== month.getMonth();
            return (
              <CalendarDropDay
                dateKey={dateKey}
                column={index % 7 + 1}
                row={Math.floor(index / 7) + 2}
                enabled={selectionMode && !selectionBusy}
                className={`workout-calendar__day${isOutsideMonth ? ' workout-calendar__day--outside' : ''}${dateKey === todayKey ? ' workout-calendar__day--today' : ''}${dateKey === selectedDate ? ' workout-calendar__day--selected' : ''}${trainingBlocks.some(block => block.start_date <= dateKey && effectiveEnd(block) >= dateKey) ? ' workout-calendar__day--block' : ''}`}
                key={dateKey}
              >
                <button
                  type="button"
                  className="workout-calendar__date-trigger"
                  onClick={() => {
                    setSelectedDate(dateKey);
                    if (isOutsideMonth) {
                      setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
                    }
                  }}
                  aria-label={`Show workouts for ${dateKey}`}
                  aria-pressed={dateKey === selectedDate}
                >
                  <time dateTime={dateKey}>{day.getDate()}</time>
                  {dayWorkouts.length > 0 && (
                    <span className="workout-calendar__indicator" aria-hidden="true">
                      {dayWorkouts.length > 1 ? dayWorkouts.length : ''}
                    </span>
                  )}
                </button>
                <div className="workout-calendar__events">
                  {dayWorkouts.map(workout => {
                    const isSelected = selectedWorkouts.has(workout.id);
                    const { name, remaining } = getWorkoutLabelParts(workout);
                    return (
                      <div className="workout-calendar__event-wrap" key={workout.id}>
                        <button
                          type="button"
                          className={`workout-calendar__event workout-calendar__event--${workout.status ?? 'scheduled'}${selectionMode ? ' workout-calendar__event--selectable' : ''}${isSelected ? ' workout-calendar__event--selected' : ''}`}
                          onClick={() => selectionMode ? toggleWorkoutSelection(workout) : setSelectedWorkout(workout)}
                          aria-label={selectionMode ? `${isSelected ? 'Deselect' : 'Select'} ${getWorkoutLabel(workout)} on ${dateKey}` : `View ${getWorkoutLabel(workout)} on ${dateKey}`}
                          aria-pressed={selectionMode ? isSelected : undefined}
                        >
                          {selectionMode && (
                            <span className="workout-calendar__selection-mark" aria-hidden="true">
                              {isSelected ? <Check size={12} strokeWidth={3} /> : null}
                            </span>
                          )}
                          <span className="workout-calendar__event-title">
                            {name}{remaining > 0 && <> <span className="workout-calendar__event-extra">+{remaining}</span></>}
                          </span>
                          <span className="workout-calendar__event-status">{getWorkoutStatus(workout.status)}</span>
                        </button>
                        {selectionMode && <WorkoutDragHandle workout={workout} surface="calendar" disabled={selectionBusy} />}
                      </div>
                    );
                  })}
                </div>
              </CalendarDropDay>
            );
          })}
          {bannerSpans.map(({ block, start, length, week, continuesBefore, continuesAfter }) => {
            const status = blockStatus(block, todayKey);
            return <button
              key={`${block.id}-${week}`}
              type="button"
              className={`workout-calendar__block-banner${status === 'active' ? ' workout-calendar__block-banner--active' : status === 'completed' || status === 'ended_early' ? ' workout-calendar__block-banner--past' : ''}${continuesBefore ? ' workout-calendar__block-banner--continues-before' : ''}${continuesAfter ? ' workout-calendar__block-banner--continues-after' : ''}`}
              style={{ gridColumn: `${start + 1} / span ${length}`, gridRow: week + 2 }}
              title={block.name}
              aria-label={`View training block ${block.name}`}
              onClick={() => setOpenBlockId(block.id)}
            ><span>{block.name}</span></button>;
          })}
        </div>
      </div>

      <div className="workout-calendar__agenda" aria-live="polite">
        <h3>{selectedDateLabel}</h3>
        {selectedDateWorkouts.length === 0 ? (
          <p>No workouts scheduled.</p>
        ) : (
          <div className="workout-calendar__agenda-list">
            {selectedDateWorkouts.map(workout => {
              const isSelected = selectedWorkouts.has(workout.id);
              return (
                <article className={`workout-calendar__agenda-item${isSelected ? ' workout-calendar__agenda-item--selected' : ''}`} key={workout.id}>
                  <div>
                    <span className="workout-calendar__agenda-status">
                      {getWorkoutStatus(workout.status)}
                    </span>
                    <p>{getWorkoutLabel(workout)}</p>
                  </div>
                  <button type="button" aria-pressed={selectionMode ? isSelected : undefined} onClick={() => selectionMode ? toggleWorkoutSelection(workout) : setSelectedWorkout(workout)}>
                    {selectionMode ? (isSelected ? 'Selected' : 'Select') : 'View'}
                  </button>
                  {selectionMode && <WorkoutDragHandle workout={workout} surface="agenda" disabled={selectionBusy} />}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {loading && <p className="workout-calendar__message" role="status">Loading calendar…</p>}
      {loadError && <p className="workout-calendar__message" role="alert">Calendar workouts could not be loaded.</p>}
      {blockLoadError && <p className="workout-calendar__message" role="alert">Training blocks could not be loaded.</p>}

      {selectedWorkout && (
        <WorkoutDetailsDrawer
          workout={selectedWorkout}
          isOpen={true}
          onClose={() => setSelectedWorkout(null)}
          tone="workout"
          onDelete={id => {
            setWorkouts(current => current.filter(workout => workout.id !== id));
            setSelectedWorkout(null);
            onDelete(id);
          }}
          onStatusChange={(id, status) => {
            setWorkouts(current => current.map(workout => workout.id === id ? { ...workout, status } : workout));
            setSelectedWorkout(current => current?.id === id ? { ...current, status } : current);
            onStatusChange(id, status);
          }}
          onWorkoutUpdated={updateWorkout}
        />
      )}
      {userId && openBlockId && <TrainingBlocksFeature userId={userId} weightSystem={user ? getAccountSettings(user).weightSystem : 'imperial'} blocks={trainingBlocks} onRefresh={refreshBlocks} openId={openBlockId} onClose={() => setOpenBlockId(null)} />}
      {showDeleteDialog && (
        <BulkDeleteDialog
          count={selectedWorkouts.size}
          onCancel={() => setShowDeleteDialog(false)}
          onConfirm={deleteSelection}
        />
      )}
      <Drawer isOpen={showMoveDrawer} onClose={() => { if (!selectionBusy) setShowMoveDrawer(false); }} tone="workout">
        <form className="workout-calendar__move-form" onSubmit={event => { event.preventDefault(); void moveSelection(); }}>
          <h2>Move {selectedWorkouts.size} {selectedWorkouts.size === 1 ? 'workout' : 'workouts'}</h2>
          <p>The earliest selected workout will move to this date. The others will keep the same number of days between them.</p>
          <label htmlFor="workout-calendar-move-date">New date for first workout</label>
          <input id="workout-calendar-move-date" type="date" required value={moveDate} disabled={selectionBusy} onChange={event => setMoveDate(event.target.value)} />
          <div className="workout-calendar__move-actions">
            <WorkoutButton label="Cancel" variant="secondary" disabled={selectionBusy} onClick={() => setShowMoveDrawer(false)} />
            <WorkoutButton label="Move workouts" loading={selectionBusy} loadingLabel="Moving…" disabled={!moveDate} type="submit" />
          </div>
        </form>
      </Drawer>
    </section>
    </DndContext>
  );
}
