import React, { HTMLAttributes, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Check, ChevronDown, ChevronUp, GripVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { TemplateGroupEditor } from '../components/TemplateGroupEditor';
import { ResponsiveSegmentedControl } from '../components/ResponsiveSegmentedControl';
import { TemplateCard } from '../components/TemplateCard';
import { WorkoutCardSkeletonGrid } from '../components/LoadingSkeletons';
import { WorkoutButton } from '../components/WorkoutButton';
import { useAuth } from '../context/AuthContext';
import { useSystemAlerts } from '../context/SystemAlertContext';
import {
  createTemplateTag,
  fetchTemplateTags,
  saveTemplateTags,
  TemplateTag,
} from '../services/templateTagService';
import {
  deleteTemplateGroup,
  fetchTemplateGroups,
  saveTemplateGroup,
  saveTemplateGroupOrder,
  saveTemplateScopeOrder,
  setTemplateGroupArchived,
  TemplateGroup,
} from '../services/templateGroupService';
import { supabase } from '../supabase/client';
import '../styles/templates.css';

interface TemplateExercise {
  id: string;
  sets: number;
  reps: number;
  duration_seconds?: number | null;
  distance_value?: number | null;
  distance_unit?: string | null;
  order: number;
  exercise: {
    name: string;
    target_muscle: string;
    exercise_type: 'strength' | 'cardio';
  };
}

interface Template {
  id: string;
  name: string;
  archived_at: string | null;
  sort_order: number;
  group_id: string | null;
  template_exercises: TemplateExercise[];
  tags: TemplateTag[];
}

type TemplateStatus = 'active' | 'archived';

const TEMPLATE_STATUS_OPTIONS = [
  { value: 'active', label: 'Active templates' },
  { value: 'archived', label: 'Archived Templates' },
] as const;

const TEMPLATE_EXERCISE_SELECTION = `
  template_exercises (
    id,
    sets,
    reps,
    duration_seconds,
    distance_value,
    distance_unit,
    order,
    exercise:exercise_id(id, name, target_muscle, exercise_type)
  )
`;

const TEMPLATE_TAG_SELECTION = `
  template_tag_links (
    tag:tag_id (id, name)
  )
`;

function SortableTemplateItem({
  children,
  disabled,
  id,
}: {
  children: (dragHandleProps: HTMLAttributes<HTMLButtonElement>) => ReactNode;
  disabled: boolean;
  id: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id,
    disabled,
  });

  return (
    <div
      className="template-sortable-item"
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {children({ ...attributes, ...listeners })}
    </div>
  );
}

function SortableGroupItem({ children, disabled, id }: {
  children: (dragHandleProps: HTMLAttributes<HTMLButtonElement>) => ReactNode;
  disabled: boolean;
  id: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: `group:${id}`, disabled });
  return (
    <div className="template-group-sortable" ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
      {children({ ...attributes, ...listeners })}
    </div>
  );
}

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [groups, setGroups] = useState<TemplateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<TemplateStatus>('active');
  const [archivingAvailable, setArchivingAvailable] = useState(true);
  const [groupingAvailable, setGroupingAvailable] = useState(true);
  const [availableTags, setAvailableTags] = useState<TemplateTag[]>([]);
  const [reorderMode, setReorderMode] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [groupEditorId, setGroupEditorId] = useState<string | null | undefined>(undefined);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);
  const groupMutationRef = useRef(false);
  const { userId, loading: authLoading } = useAuth();
  const { showAlert } = useSystemAlerts();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    async function fetchTemplates() {
      if (!userId) return;

      const [initialResult, tagsResult, groupsResult] = await Promise.all([
        supabase
        .from('templates')
        .select(`
          id,
          name,
          archived_at,
          sort_order,
          group_id,
          ${TEMPLATE_TAG_SELECTION},
          ${TEMPLATE_EXERCISE_SELECTION}
        `)
        .eq('user_id', userId)
        .order('sort_order', { ascending: true }),
        fetchTemplateTags(userId),
        fetchTemplateGroups(userId),
      ]);

      let templateData: any[] | null = initialResult.data;
      let templateError = initialResult.error;

      if (templateError?.code === '42703' && templateError.message.includes('group_id')) {
        const fallbackResult = await supabase
          .from('templates')
          .select(`
            id,
            name,
            archived_at,
            sort_order,
            ${TEMPLATE_TAG_SELECTION},
            ${TEMPLATE_EXERCISE_SELECTION}
          `)
          .eq('user_id', userId)
          .order('sort_order', { ascending: true });
        templateData = fallbackResult.data;
        templateError = fallbackResult.error;
        setGroupingAvailable(false);
      }

      if (
        templateError?.code === '42703' &&
        templateError.message.includes('archived_at')
      ) {
        const fallbackResult = await supabase
          .from('templates')
          .select(`
            id,
            name,
            ${TEMPLATE_EXERCISE_SELECTION}
          `)
          .eq('user_id', userId)
          .order('name', { ascending: true });
        templateData = fallbackResult.data;
        templateError = fallbackResult.error;
        setArchivingAvailable(false);
      } else if (!templateError) {
        setArchivingAvailable(true);
      }

      if (templateError) {
        console.error('Error fetching templates:', templateError);
        showAlert('Could not load templates.', { tone: 'error' });
      } else {
        const cleaned = (templateData ?? []).map((template: any) => ({
          ...template,
          archived_at: template.archived_at ?? null,
          sort_order: template.sort_order ?? Number.MAX_SAFE_INTEGER,
          group_id: template.group_id ?? null,
          tags: (template.template_tag_links ?? [])
            .map((link: any) => Array.isArray(link.tag) ? link.tag[0] : link.tag)
            .filter(Boolean)
            .sort((a: TemplateTag, b: TemplateTag) => a.name.localeCompare(b.name)),
          template_exercises: template.template_exercises.map((templateExercise: any) => ({
            id: templateExercise.id,
            sets: templateExercise.sets,
            reps: templateExercise.reps,
            duration_seconds: templateExercise.duration_seconds,
            distance_value: templateExercise.distance_value,
            distance_unit: templateExercise.distance_unit,
            order: templateExercise.order,
            exercise: Array.isArray(templateExercise.exercise)
              ? templateExercise.exercise[0]
              : templateExercise.exercise,
          })),
        }));
        setTemplates(cleaned);
      }
      if (tagsResult.error) {
        showAlert(tagsResult.error, { tone: 'error' });
      } else {
        setAvailableTags(tagsResult.data ?? []);
      }
      if (groupsResult.error) {
        showAlert(groupsResult.error, { tone: 'error' });
      } else {
        setGroups(groupsResult.data ?? []);
        setGroupingAvailable(groupsResult.available);
      }
      setLoading(false);
    }

    if (authLoading) return;

    if (!userId) {
      setTemplates([]);
      setGroups([]);
      setAvailableTags([]);
      setLoading(false);
      return;
    }

    fetchTemplates();
  }, [authLoading, showAlert, userId, reloadKey]);

  const archivedTemplates = useMemo(
    () => templates.filter(template => template.archived_at !== null),
    [templates]
  );
  const hasArchivedContent = archivedTemplates.length > 0 || groups.some(group => group.archived_at !== null);
  const statusTemplates = useMemo(() => templates
    .filter(template => (template.archived_at !== null) === (selectedStatus === 'archived'))
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id)),
  [selectedStatus, templates]);
  const statusGroups = useMemo(() => groups
    .filter(group => (group.archived_at !== null) === (selectedStatus === 'archived'))
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id)),
  [groups, selectedStatus]);
  const ungroupedTemplates = useMemo(() => statusTemplates.filter(template => !template.group_id), [statusTemplates]);
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const visibleUngrouped = ungroupedTemplates.filter(template =>
    !normalizedQuery || template.name.toLocaleLowerCase().includes(normalizedQuery)
  );
  const visibleGroups = statusGroups.map(group => {
    const members = statusTemplates.filter(template => template.group_id === group.id);
    const groupMatches = group.name.toLocaleLowerCase().includes(normalizedQuery);
    return {
      group,
      members: !normalizedQuery || groupMatches
        ? members
        : members.filter(template => template.name.toLocaleLowerCase().includes(normalizedQuery)),
      visible: !normalizedQuery || groupMatches || members.some(template => template.name.toLocaleLowerCase().includes(normalizedQuery)),
    };
  }).filter(item => item.visible);
  const editorGroup = groupEditorId ? groups.find(group => group.id === groupEditorId) ?? null : null;
  const editorCandidates = groupEditorId
    ? [...statusTemplates.filter(template => template.group_id === groupEditorId), ...ungroupedTemplates]
    : ungroupedTemplates;
  const editorSelectedIds = groupEditorId
    ? statusTemplates.filter(template => template.group_id === groupEditorId).map(template => template.id)
    : [];
  const canReorder = statusGroups.length > 1 || ungroupedTemplates.length > 1
    || statusGroups.some(group => statusTemplates.filter(template => template.group_id === group.id).length > 1);

  useEffect(() => {
    if (!hasArchivedContent && selectedStatus === 'archived') {
      setSelectedStatus('active');
    }
  }, [hasArchivedContent, selectedStatus]);

  useEffect(() => {
    setReorderMode(false);
  }, [searchQuery, selectedStatus]);

  const persistTemplateOrder = async (orderedTemplates: Template[], groupId: string | null) => {
    if (savingOrder) return;
    const previousTemplates = templates;
    const nextOrderById = new Map(
      orderedTemplates.map((template, index) => [template.id, (index + 1) * 1024])
    );
    setTemplates(current => current.map(template =>
      nextOrderById.has(template.id)
        ? { ...template, sort_order: nextOrderById.get(template.id)! }
        : template
    ));
    setSavingOrder(true);
    const error = await saveTemplateScopeOrder(selectedStatus === 'archived', groupId, orderedTemplates.map(template => template.id));
    setSavingOrder(false);
    if (error) {
      setTemplates(previousTemplates);
      showAlert(error, { tone: 'error' });
    }
  };

  const persistGroupOrder = async (orderedGroups: TemplateGroup[]) => {
    if (savingOrder) return;
    const previousGroups = groups;
    const nextOrderById = new Map(orderedGroups.map((group, index) => [group.id, (index + 1) * 1024]));
    setGroups(current => current.map(group => nextOrderById.has(group.id)
      ? { ...group, sort_order: nextOrderById.get(group.id)! }
      : group));
    setSavingOrder(true);
    const error = await saveTemplateGroupOrder(selectedStatus === 'archived', orderedGroups.map(group => group.id));
    setSavingOrder(false);
    if (error) {
      setGroups(previousGroups);
      showAlert(error, { tone: 'error' });
    }
  };

  const moveTemplate = (templateId: string, groupId: string | null, offset: -1 | 1) => {
    const scope = statusTemplates.filter(template => template.group_id === groupId);
    const oldIndex = scope.findIndex(template => template.id === templateId);
    const newIndex = oldIndex + offset;
    if (oldIndex < 0 || newIndex < 0 || newIndex >= scope.length) return;
    void persistTemplateOrder(arrayMove(scope, oldIndex, newIndex), groupId);
  };

  const moveGroup = (groupId: string, offset: -1 | 1) => {
    const oldIndex = statusGroups.findIndex(group => group.id === groupId);
    const newIndex = oldIndex + offset;
    if (oldIndex < 0 || newIndex < 0 || newIndex >= statusGroups.length) return;
    void persistGroupOrder(arrayMove(statusGroups, oldIndex, newIndex));
  };

  const handleTemplateDragEnd = (event: DragEndEvent, groupId: string | null) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const scope = statusTemplates.filter(template => template.group_id === groupId);
    const oldIndex = scope.findIndex(template => template.id === active.id);
    const newIndex = scope.findIndex(template => template.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    void persistTemplateOrder(arrayMove(scope, oldIndex, newIndex), groupId);
  };

  const handleGroupDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = statusGroups.findIndex(group => `group:${group.id}` === active.id);
    const newIndex = statusGroups.findIndex(group => `group:${group.id}` === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    void persistGroupOrder(arrayMove(statusGroups, oldIndex, newIndex));
  };

  const handleCreateTag = async (name: string) => {
    if (!userId) return { data: null, error: 'You must be signed in to create tags.' };
    const result = await createTemplateTag({ name, userId });
    if (result.data) {
      setAvailableTags(current => [...current, result.data!].sort((a, b) => a.name.localeCompare(b.name)));
    }
    return result;
  };

  const handleSaveTags = async (templateId: string, tagIds: string[]) => {
    const result = await saveTemplateTags({ templateId, tagIds });
    if (result.error) return result.error;
    const selectedTagIds = new Set(tagIds);
    setTemplates(current => current.map(template =>
      template.id === templateId
        ? { ...template, tags: availableTags.filter(tag => selectedTagIds.has(tag.id)) }
        : template
    ));
    showAlert('Template tags saved.', { tone: 'success' });
    return null;
  };

  const deleteTemplate = async (id: string) => {
    if (!window.confirm('Permanently delete this template? This cannot be undone.')) return;
    if (!userId) return;

    const { error } = await supabase
      .from('templates')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);

    if (error) {
      console.error('Error deleting template:', error);
      showAlert('Could not delete template.', { tone: 'error' });
    } else {
      setTemplates(previous => previous.filter(template => template.id !== id));
    }
  };

  const setTemplateArchivedState = async (id: string, archived: boolean) => {
    if (!userId) return;

    const archivedAt = archived ? new Date().toISOString() : null;
    const { error } = await supabase
      .from('templates')
      .update({ archived_at: archivedAt })
      .eq('id', id)
      .eq('user_id', userId);

    if (error) {
      console.error(`Error ${archived ? 'archiving' : 'de-archiving'} template:`, error);
      showAlert(`Could not ${archived ? 'archive' : 'de-archive'} template.`, {
        tone: 'error',
      });
      return;
    }

    setTemplates(previous =>
      previous.map(template =>
        template.id === id ? { ...template, archived_at: archivedAt } : template
      )
    );
  };

  const renameTemplate = (id: string) => {
    const currentTemplate = templates.find(template => template.id === id);
    if (!currentTemplate) return;
    const newName = window.prompt('Enter new template name:', currentTemplate.name)?.trim();
    if (!newName || !userId) return;

    supabase
      .from('templates')
      .update({ name: newName })
      .eq('id', id)
      .eq('user_id', userId)
      .then(({ error }) => {
        if (error) {
          showAlert('Failed to rename template.', { tone: 'error' });
        } else {
          setTemplates(previous =>
            previous.map(template =>
              template.id === id ? { ...template, name: newName } : template
            )
          );
        }
      });
  };

  const refresh = () => setReloadKey(current => current + 1);

  const handleSaveGroup = async (name: string, templateIds: string[]) => {
    const result = await saveTemplateGroup({
      groupId: groupEditorId ?? null,
      name,
      templateIds,
      archived: selectedStatus === 'archived',
    });
    if (result.error) return result.error;
    setGroupEditorId(undefined);
    refresh();
    return null;
  };

  const handleRemoveFromGroup = async (templateId: string, group: TemplateGroup) => {
    if (groupMutationRef.current) return;
    groupMutationRef.current = true;
    const remainingIds = templates
      .filter(template => template.group_id === group.id && template.id !== templateId)
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
      .map(template => template.id);
    const result = await saveTemplateGroup({
      groupId: group.id,
      name: group.name,
      templateIds: remainingIds,
      archived: group.archived_at !== null,
    });
    if (result.error) showAlert(result.error, { tone: 'error' });
    else {
      setTemplates(current => current.map(template => template.id === templateId
        ? { ...template, group_id: null }
        : template));
      refresh();
    }
    groupMutationRef.current = false;
  };

  const handleDeleteGroup = async (group: TemplateGroup) => {
    if (!window.confirm(`Delete “${group.name}”? Its templates will remain ungrouped.`)) return;
    if (groupMutationRef.current) return;
    groupMutationRef.current = true;
    const error = await deleteTemplateGroup(group.id);
    if (error) showAlert(error, { tone: 'error' });
    else {
      setGroups(current => current.filter(item => item.id !== group.id));
      setTemplates(current => current.map(template => template.group_id === group.id
        ? { ...template, group_id: null }
        : template));
      refresh();
    }
    groupMutationRef.current = false;
  };

  const handleGroupArchive = async (group: TemplateGroup) => {
    if (groupMutationRef.current) return;
    groupMutationRef.current = true;
    const error = await setTemplateGroupArchived(group.id, group.archived_at === null);
    if (error) showAlert(error, { tone: 'error' });
    else {
      const nextArchivedAt = group.archived_at ? null : new Date().toISOString();
      const destinationOrder = groups
        .filter(item => (item.archived_at !== null) === (nextArchivedAt !== null))
        .reduce((max, item) => Math.max(max, item.sort_order), 0) + 1024;
      setGroups(current => current.map(item => item.id === group.id
        ? { ...item, archived_at: nextArchivedAt, sort_order: destinationOrder }
        : item));
      setTemplates(current => current.map(template => template.group_id === group.id
        ? { ...template, archived_at: nextArchivedAt }
        : template));
      refresh();
    }
    groupMutationRef.current = false;
  };

  const renderTemplate = (template: Template, index: number, scope: Template[], group: TemplateGroup | null) => (
    <SortableTemplateItem disabled={!reorderMode || savingOrder} id={template.id} key={template.id}>
      {dragHandleProps => (
        <TemplateCard
          template={{
            id: template.id,
            name: template.name,
            exercises: template.template_exercises,
            tags: template.tags,
          }}
          status={selectedStatus}
          onRename={selectedStatus === 'active' ? renameTemplate : undefined}
          onArchive={archivingAvailable ? id => setTemplateArchivedState(id, true) : undefined}
          onRestore={id => setTemplateArchivedState(id, false)}
          onRemoveFromGroup={group ? id => { void handleRemoveFromGroup(id, group); } : undefined}
          tone="library"
          onDelete={deleteTemplate}
          availableTags={availableTags}
          onCreateTag={handleCreateTag}
          onSaveTags={handleSaveTags}
          reorderMode={reorderMode}
          dragHandleProps={dragHandleProps}
          moveUpDisabled={savingOrder || index === 0}
          moveDownDisabled={savingOrder || index === scope.length - 1}
          onMoveUp={() => moveTemplate(template.id, group?.id ?? null, -1)}
          onMoveDown={() => moveTemplate(template.id, group?.id ?? null, 1)}
        />
      )}
    </SortableTemplateItem>
  );

  return (
    <Layout unboxed>
      <h1 style={{ fontFamily: 'var(--font-headline)' }}>Saved Templates</h1>

      {!loading && (templates.length > 0 || groups.length > 0) && (
        <div className="templates-page__controls" data-tone="library">
          <div className="templates-page__primary-controls">
            <div className="template-search-field">
              <span className="template-search-row">
                <Search aria-hidden="true" size={18} />
                <input
                  aria-label="Search templates"
                  className="template-search"
                  onChange={event => setSearchQuery(event.target.value)}
                  placeholder="Search groups and templates..."
                  type="search"
                  value={searchQuery}
                />
              </span>
            </div>
            <div className="templates-page__actions">
              {canReorder && (
                <WorkoutButton
                  label={reorderMode ? 'Done' : 'Reorder'}
                  icon={reorderMode ? <Check size={18} /> : <GripVertical size={18} />}
                  variant={reorderMode ? 'primary' : 'secondary'}
                  disabled={Boolean(searchQuery.trim()) || savingOrder}
                  onClick={() => setReorderMode(current => !current)}
                />
              )}
              {groupingAvailable && (
                <WorkoutButton
                  label="Create Group"
                  icon={<Plus size={18} />}
                  variant="secondary"
                  disabled={ungroupedTemplates.length === 0 || reorderMode}
                  onClick={() => setGroupEditorId(null)}
                />
              )}
            </div>
          </div>
          {hasArchivedContent && (
            <ResponsiveSegmentedControl
              options={TEMPLATE_STATUS_OPTIONS}
              value={selectedStatus}
              onChange={value => { setSelectedStatus(value as TemplateStatus); setGroupEditorId(undefined); }}
            />
          )}
        </div>
      )}

      {!loading && !archivingAvailable && (
        <p className="templates-page__notice" role="status">
          Template archiving will be available after the pending database update is applied.
        </p>
      )}

      {!loading && !groupingAvailable && (
        <p className="templates-page__notice" role="status">
          Template grouping will be available after the pending database update is applied.
        </p>
      )}

      {loading ? (
        <WorkoutCardSkeletonGrid
          rows={2}
          tone="library"
          label="Loading workout templates"
        />
      ) : templates.length === 0 && groups.length === 0 ? (
        <p className="templates-page__empty">No templates found.</p>
      ) : visibleUngrouped.length === 0 && visibleGroups.length === 0 ? (
        <p className="templates-page__empty">
          {searchQuery.trim()
            ? `No ${selectedStatus} groups or templates match your search.`
            : `No ${selectedStatus} groups or templates found.`}
        </p>
      ) : (
        <div className="templates-page__results" data-tone="library">
          {visibleGroups.length > 0 && (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleGroupDragEnd}>
              <SortableContext items={visibleGroups.map(item => `group:${item.group.id}`)} strategy={rectSortingStrategy}>
                <div className="template-groups">
                  {visibleGroups.map(({ group, members }, index) => {
                    const expanded = Boolean(normalizedQuery) || !collapsedGroups.has(group.id);
                    return (
                      <SortableGroupItem disabled={!reorderMode || savingOrder} id={group.id} key={group.id}>
                        {dragHandleProps => (
                          <section className="template-group" aria-label={group.name}>
                            <div className="template-group__header">
                              <button className="template-group__toggle" type="button" aria-expanded={expanded} onClick={() => setCollapsedGroups(current => {
                                const next = new Set(current);
                                next.has(group.id) ? next.delete(group.id) : next.add(group.id);
                                return next;
                              })}>
                                {expanded ? <ChevronUp aria-hidden="true" size={22} /> : <ChevronDown aria-hidden="true" size={22} />}
                                <span>{group.name}</span>
                              </button>
                              <div className="template-group__actions">
                                {reorderMode ? (
                                  <>
                                    <button type="button" aria-label={`Drag group ${group.name}`} className="template-group__icon-button" {...dragHandleProps}><GripVertical aria-hidden="true" size={20} /></button>
                                    <button type="button" aria-label={`Move group ${group.name} up`} className="template-group__mobile-order" disabled={savingOrder || index === 0} onClick={() => moveGroup(group.id, -1)}><ArrowUp aria-hidden="true" size={20} /></button>
                                    <button type="button" aria-label={`Move group ${group.name} down`} className="template-group__mobile-order" disabled={savingOrder || index === visibleGroups.length - 1} onClick={() => moveGroup(group.id, 1)}><ArrowDown aria-hidden="true" size={20} /></button>
                                  </>
                                ) : (
                                  <>
                                    <button type="button" className="template-group__action" aria-label={`${group.archived_at ? 'Restore' : 'Archive'} group ${group.name}`} onClick={() => { void handleGroupArchive(group); }}>
                                      {group.archived_at ? <ArchiveRestore aria-hidden="true" size={18} /> : <Archive aria-hidden="true" size={18} />}
                                      <span>{group.archived_at ? 'Restore' : 'Archive'}</span>
                                    </button>
                                    <button type="button" className="template-group__action" aria-label={`Edit group ${group.name}`} onClick={() => setGroupEditorId(group.id)}><Pencil aria-hidden="true" size={18} /><span>Edit</span></button>
                                    <button type="button" className="template-group__action" aria-label={`Delete group ${group.name}`} onClick={() => { void handleDeleteGroup(group); }}><Trash2 aria-hidden="true" size={18} /><span>Delete</span></button>
                                  </>
                                )}
                              </div>
                            </div>
                            {expanded && (
                              members.length > 0 ? (
                                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={event => handleTemplateDragEnd(event, group.id)}>
                                  <SortableContext items={members.map(template => template.id)} strategy={rectSortingStrategy}>
                                    <div className="past-workouts template-group__cards">
                                      {members.map((template, memberIndex) => renderTemplate(template, memberIndex, members, group))}
                                    </div>
                                  </SortableContext>
                                </DndContext>
                              ) : <p className="template-group__empty">No templates in this group.</p>
                            )}
                          </section>
                        )}
                      </SortableGroupItem>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          )}
          {visibleUngrouped.length > 0 && (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={event => handleTemplateDragEnd(event, null)}>
              <SortableContext items={visibleUngrouped.map(template => template.id)} strategy={rectSortingStrategy}>
                <div className="past-workouts templates-page__ungrouped">
                  {visibleUngrouped.map((template, index) => renderTemplate(template, index, visibleUngrouped, null))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
      )}
      <TemplateGroupEditor
        isOpen={groupEditorId !== undefined}
        group={editorGroup}
        candidates={editorCandidates.map(template => ({ id: template.id, name: template.name }))}
        selectedTemplateIds={editorSelectedIds}
        onClose={() => setGroupEditorId(undefined)}
        onSave={handleSaveGroup}
      />
    </Layout>
  );
}
