import { supabase } from '../supabase/client';

export interface TemplateGroup {
  id: string;
  name: string;
  archived_at: string | null;
  sort_order: number;
}

type Result<T> = { data: T | null; error: string | null };

export async function fetchTemplateGroups(userId: string): Promise<Result<TemplateGroup[]> & { available: boolean }> {
  const { data, error } = await supabase
    .from('template_groups')
    .select('id, name, archived_at, sort_order')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true });

  if (error?.code === '42P01' || error?.code === 'PGRST205') {
    return { data: [], error: null, available: false };
  }
  return error
    ? { data: null, error: 'Could not load template groups.', available: true }
    : { data: (data ?? []) as TemplateGroup[], error: null, available: true };
}

export async function saveTemplateGroup({
  groupId,
  name,
  templateIds,
  archived,
}: {
  groupId: string | null;
  name: string;
  templateIds: string[];
  archived: boolean;
}): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('save_template_group', {
    target_group_id: groupId,
    group_name: name.trim(),
    selected_template_ids: templateIds,
    target_archived: archived,
  });
  return error || !data
    ? { data: null, error: error?.message ?? 'Could not save template group.' }
    : { data: data as string, error: null };
}

export async function deleteTemplateGroup(groupId: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_template_group', { target_group_id: groupId });
  return error?.message ?? null;
}

export async function setTemplateGroupArchived(groupId: string, archived: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_template_group_archived', {
    target_group_id: groupId,
    target_archived: archived,
  });
  return error?.message ?? null;
}

export async function saveTemplateGroupOrder(archived: boolean, groupIds: string[]): Promise<string | null> {
  const { error } = await supabase.rpc('reorder_template_groups', {
    target_archived: archived,
    ordered_group_ids: groupIds,
  });
  return error?.message ?? null;
}

export async function saveTemplateScopeOrder(archived: boolean, groupId: string | null, templateIds: string[]): Promise<string | null> {
  const { error } = await supabase.rpc('reorder_template_scope', {
    target_group_id: groupId,
    target_archived: archived,
    ordered_template_ids: templateIds,
  });
  return error?.message ?? null;
}
