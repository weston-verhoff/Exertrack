import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TemplatesPage from './templates';
import {
  fetchTemplateTags,
  saveTemplateTags,
} from '../services/templateTagService';
import {
  deleteTemplateGroup,
  fetchTemplateGroups,
  saveTemplateGroup,
  saveTemplateGroupOrder,
  saveTemplateScopeOrder,
  setTemplateGroupArchived,
} from '../services/templateGroupService';

const mockShowAlert = jest.fn();
const mockUpdates: Array<Record<string, unknown>> = [];
let mockTemplateRows: any[] = [];
let mockGroupRows: any[] = [];
let mockArchivedColumnMissing = false;

function mockMakeQuery() {
  let selectedColumns = '';
  const query: any = {
    select: jest.fn((columns: string) => {
      selectedColumns = columns;
      return query;
    }),
    update: jest.fn((values: Record<string, unknown>) => {
      mockUpdates.push(values);
      return query;
    }),
    delete: jest.fn(() => query),
    eq: jest.fn(() => query),
    order: jest.fn(() =>
      Promise.resolve(
        mockArchivedColumnMissing && selectedColumns.includes('archived_at')
          ? {
              data: null,
              error: {
                code: '42703',
                message: 'column templates.archived_at does not exist',
              },
            }
          : { data: mockTemplateRows, error: null }
      )
    ),
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
      Promise.resolve({ data: null, error: null }).then(resolve, reject),
  };
  return query;
}

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });

jest.mock('../supabase/client', () => ({
  supabase: { from: () => mockMakeQuery() },
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userId: 'user-1', loading: false }),
}));

jest.mock('../context/SystemAlertContext', () => ({
  useSystemAlerts: () => ({ showAlert: mockShowAlert }),
}));

jest.mock('../services/templateTagService', () => ({
  createTemplateTag: jest.fn(),
  fetchTemplateTags: jest.fn(),
  saveTemplateTags: jest.fn(),
}));

jest.mock('../services/templateGroupService', () => ({
  deleteTemplateGroup: jest.fn(),
  fetchTemplateGroups: jest.fn(),
  saveTemplateGroup: jest.fn(),
  saveTemplateGroupOrder: jest.fn(),
  saveTemplateScopeOrder: jest.fn(),
  setTemplateGroupArchived: jest.fn(),
}));

jest.mock('../components/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('../components/ResponsiveSegmentedControl', () => ({
  ResponsiveSegmentedControl: ({ options, value, onChange }: any) => (
    <div>
      {options.map((option: any) => (
        <button
          aria-pressed={value === option.value}
          key={option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
}));

const row = (id: string, name: string, archived_at: string | null, sort_order = 0, tags: any[] = [], group_id: string | null = null) => ({
  id,
  name,
  archived_at,
  sort_order,
  group_id,
  template_tag_links: tags.map(tag => ({ tag })),
  template_exercises: [],
});

const groupRow = (id: string, name: string, archived_at: string | null, sort_order = 0) => ({ id, name, archived_at, sort_order });

const renderPage = () => render(<TemplatesPage />);

describe('TemplatesPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTemplateRows = [];
    mockGroupRows = [];
    mockArchivedColumnMissing = false;
    mockUpdates.length = 0;
    mockShowAlert.mockClear();
    (fetchTemplateTags as jest.Mock).mockResolvedValue({ data: [], error: null });
    (saveTemplateTags as jest.Mock).mockResolvedValue({ data: true, error: null });
    (fetchTemplateGroups as jest.Mock).mockImplementation(async () => ({ data: mockGroupRows, error: null, available: true }));
    (saveTemplateGroup as jest.Mock).mockResolvedValue({ data: 'group-new', error: null });
    (saveTemplateGroupOrder as jest.Mock).mockResolvedValue(null);
    (saveTemplateScopeOrder as jest.Mock).mockResolvedValue(null);
    (deleteTemplateGroup as jest.Mock).mockResolvedValue(null);
    (setTemplateGroupArchived as jest.Mock).mockResolvedValue(null);
  });

  it('searches active templates and hides the segments when nothing is archived', async () => {
    mockTemplateRows = [
      row('one', 'Lower body', null),
      row('two', 'Upper body', null),
    ];
    renderPage();

    expect(await screen.findByText('Lower body')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archived Templates' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), {
      target: { value: 'upper' },
    });

    expect(screen.queryByText('Lower body')).not.toBeInTheDocument();
    expect(screen.getByText('Upper body')).toBeInTheDocument();
  });

  it('switches between active and archived actions and restores a template', async () => {
    mockTemplateRows = [
      row('active', 'Active plan', null),
      row('archived', 'Old plan', '2026-09-01T00:00:00.000Z'),
    ];
    renderPage();

    expect(await screen.findByText('Active plan')).toBeInTheDocument();
    expect(screen.queryByText('Old plan')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Archived Templates' }));

    expect(await screen.findByText('Old plan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'De-archive' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'De-archive' }));

    await waitFor(() => expect(mockUpdates).toContainEqual({ archived_at: null }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Archived Templates' })).not.toBeInTheDocument()
    );
    expect(await screen.findByText('Old plan')).toBeInTheDocument();
  });

  it('archives active templates instead of deleting them', async () => {
    mockTemplateRows = [row('active', 'Active plan', null)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    await waitFor(() =>
      expect(mockUpdates.some(update => typeof update.archived_at === 'string')).toBe(true)
    );
    await waitFor(() => expect(screen.queryByText('Active plan')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Archived Templates' })).toBeInTheDocument();
  });

  it('loads active templates safely when the archive migration is still pending', async () => {
    mockArchivedColumnMissing = true;
    mockTemplateRows = [row('active', 'Existing plan', null)];
    renderPage();

    expect(await screen.findByText('Existing plan')).toBeInTheDocument();
    expect(
      screen.getByText(/Template archiving will be available after the pending database update/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it('reorders ungrouped active templates', async () => {
    mockTemplateRows = [
      row('one', 'Lower body', null, 1024),
      row('two', 'Upper body', null, 2048),
    ];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Lower body down' }));

    await waitFor(() => expect(saveTemplateScopeOrder).toHaveBeenCalledWith(false, null, ['two', 'one']));
    expect(screen.getByRole('button', { name: 'Move Upper body up' })).toBeDisabled();
  });

  it('saves tag assignments from the template drawer', async () => {
    const pushTag = { id: 'tag-1', name: 'Push' };
    mockTemplateRows = [row('one', 'Push day', null, 1024, [pushTag])];
    (fetchTemplateTags as jest.Mock).mockResolvedValue({ data: [pushTag], error: null });
    renderPage();

    expect(await screen.findByText('Push')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit tags for Push day' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Push' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(saveTemplateTags).toHaveBeenCalledWith({
      templateId: 'one',
      tagIds: [],
    }));
  });

  it('requires a name and selection before creating a group', async () => {
    mockTemplateRows = [row('one', 'Push day', null, 1024), row('two', 'Leg day', null, 2048)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Create Group' }));
    const create = screen.getByRole('button', { name: 'Create Template Group' });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Upper body' } });
    expect(create).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Push day' }));
    expect(create).toBeEnabled();
    fireEvent.click(create);

    await waitFor(() => expect(saveTemplateGroup).toHaveBeenCalledWith({
      groupId: null,
      name: 'Upper body',
      templateIds: ['one'],
      archived: false,
    }));
  });

  it('shows full template cards in a group and expands a collapsed group for search', async () => {
    mockTemplateRows = [row('one', 'Bench press', null, 1024, [], 'group-1'), row('two', 'Shoulder press', null, 2048, [], 'group-1')];
    mockGroupRows = [groupRow('group-1', 'Push day', null, 1024)];
    renderPage();

    expect(await screen.findByRole('region', { name: 'Push day' })).toBeInTheDocument();
    expect(screen.getByText('Bench press')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Import' })).toHaveLength(2);
    expect(screen.queryByText('Ungrouped templates')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Push day' }));
    expect(screen.queryByText('Bench press')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'bench' } });
    expect(screen.getByText('Bench press')).toBeInTheDocument();
    expect(screen.queryByText('Shoulder press')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'push' } });
    expect(screen.getByText('Bench press')).toBeInTheDocument();
    expect(screen.getByText('Shoulder press')).toBeInTheDocument();
  });

  it('keeps an empty archived group accessible and restores it as a whole', async () => {
    mockGroupRows = [groupRow('group-1', 'Old routines', '2026-09-01T00:00:00.000Z', 1024)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Archived Templates' }));
    expect(screen.getByRole('region', { name: 'Old routines' })).toBeInTheDocument();
    expect(screen.getByText('No templates in this group.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore group Old routines' }));
    await waitFor(() => expect(setTemplateGroupArchived).toHaveBeenCalledWith('group-1', false));
  });

  it('edits membership without offering templates from another group and permits an empty group', async () => {
    mockTemplateRows = [
      row('one', 'Bench press', null, 1024, [], 'group-1'),
      row('two', 'Squat', null, 2048),
      row('three', 'Row', null, 3072, [], 'group-2'),
    ];
    mockGroupRows = [groupRow('group-1', 'Push day', null, 1024), groupRow('group-2', 'Pull day', null, 2048)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit group Push day' }));
    expect(screen.getByRole('checkbox', { name: 'Bench press' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Squat' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Row' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bench press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Template Group' }));
    await waitFor(() => expect(saveTemplateGroup).toHaveBeenCalledWith({
      groupId: 'group-1', name: 'Push day', templateIds: [], archived: false,
    }));
  });

  it('reorders templates inside a group without changing membership', async () => {
    mockTemplateRows = [
      row('one', 'Bench press', null, 1024, [], 'group-1'),
      row('two', 'Shoulder press', null, 2048, [], 'group-1'),
    ];
    mockGroupRows = [groupRow('group-1', 'Push day', null, 1024)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Bench press down' }));
    await waitFor(() => expect(saveTemplateScopeOrder).toHaveBeenCalledWith(false, 'group-1', ['two', 'one']));
  });

  it('uses the grouped card icon to remove a template while keeping the group', async () => {
    mockTemplateRows = [row('one', 'Bench press', null, 1024, [], 'group-1')];
    mockGroupRows = [groupRow('group-1', 'Push day', null, 1024)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove Bench press from group' }));
    await waitFor(() => expect(saveTemplateGroup).toHaveBeenCalledWith({
      groupId: 'group-1', name: 'Push day', templateIds: [], archived: false,
    }));
    expect(screen.getByRole('region', { name: 'Push day' })).toBeInTheDocument();
  });

  it('deletes only the group', async () => {
    mockTemplateRows = [row('one', 'Bench press', null, 1024, [], 'group-1')];
    mockGroupRows = [groupRow('group-1', 'Push day', null, 1024)];
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Delete group Push day' }));
    await waitFor(() => expect(deleteTemplateGroup).toHaveBeenCalledWith('group-1'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('templates will remain ungrouped'));
    confirm.mockRestore();
  });

  it('reorders groups in Archived and replaces a grouped template restore action', async () => {
    const archived = '2026-09-01T00:00:00.000Z';
    mockTemplateRows = [row('one', 'Old plan', archived, 1024, [], 'group-1')];
    mockGroupRows = [groupRow('group-1', 'Old routines', archived, 1024), groupRow('group-2', 'Other routines', archived, 2048)];
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Archived Templates' }));
    expect(screen.getByRole('button', { name: 'Remove Old plan from group' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'De-archive' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move group Old routines down' }));
    await waitFor(() => expect(saveTemplateGroupOrder).toHaveBeenCalledWith(true, ['group-2', 'group-1']));
  });
});
