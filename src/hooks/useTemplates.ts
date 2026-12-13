import { useEffect, useState } from 'react';
import { supabase } from '../supabase/client';
import { useAuth } from '../context/AuthContext';
import { fetchTemplateGroups, TemplateGroup } from '../services/templateGroupService';

export interface ImportTemplate {
  id: string;
  name: string;
  group_id: string | null;
  sort_order: number;
  template_exercises: {
    order: number;
    exercise: { name: string } | null;
  }[];
}

const EXERCISE_PREVIEW = 'template_exercises(order, exercise:exercise_id(name))';

export function useTemplates(enabled = true) {
  const [templates, setTemplates] = useState<ImportTemplate[]>([]);
  const [groups, setGroups] = useState<TemplateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { userId, loading: authLoading } = useAuth();

  useEffect(() => {
    if (!enabled) return;
    if (authLoading) return;
    if (!userId) {
      setTemplates([]);
      setGroups([]);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchTemplates() {
      setLoading(true);
      setError(null);

      const fetchRows = (includeGroup: boolean, includeArchive: boolean, orderColumn: 'sort_order' | 'created_at') => {
        const columns = [
          'id', 'name',
          ...(includeGroup ? ['group_id'] : []),
          ...(includeArchive ? ['archived_at'] : []),
          ...(orderColumn === 'sort_order' ? ['sort_order'] : []),
          EXERCISE_PREVIEW,
        ].join(', ');
        let query = supabase.from('templates').select(columns).eq('user_id', userId!);
        if (includeArchive) query = query.is('archived_at', null);
        return query.order(orderColumn, { ascending: orderColumn === 'sort_order' });
      };

      let includeGroup = true;
      let includeArchive = true;
      let orderColumn: 'sort_order' | 'created_at' = 'sort_order';
      let result = await fetchRows(includeGroup, includeArchive, orderColumn);
      for (let attempt = 0; result.error?.code === '42703' && attempt < 3; attempt++) {
        const message = result.error.message;
        if (message.includes('group_id') && includeGroup) includeGroup = false;
        else if (message.includes('archived_at') && includeArchive) includeArchive = false;
        else if (message.includes('sort_order') && orderColumn === 'sort_order') orderColumn = 'created_at';
        else break;
        result = await fetchRows(includeGroup, includeArchive, orderColumn);
      }

      const groupsResult = includeGroup ? await fetchTemplateGroups(userId!) : null;
      if (cancelled) return;
      if (result.error) {
        console.error('Error fetching templates:', result.error);
        setError('Could not load templates.');
        setTemplates([]);
      } else {
        setTemplates((result.data ?? []).map((row: any) => ({
          id: row.id,
          name: row.name,
          group_id: row.group_id ?? null,
          sort_order: row.sort_order ?? Number.MAX_SAFE_INTEGER,
          template_exercises: (row.template_exercises ?? []).map((item: any) => ({
            order: item.order,
            exercise: Array.isArray(item.exercise) ? item.exercise[0] ?? null : item.exercise ?? null,
          })).sort((a: { order: number }, b: { order: number }) => a.order - b.order),
        })));
      }
      if (groupsResult?.error) setError(groupsResult.error);
      setGroups((groupsResult?.data ?? []).filter(group => !group.archived_at));
      setLoading(false);
    }

    void fetchTemplates();
    return () => { cancelled = true; };
  }, [authLoading, enabled, userId]);

  return { templates, groups, loading, error };
}
