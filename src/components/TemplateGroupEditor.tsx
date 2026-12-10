import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { Drawer } from './Drawer';
import { WorkoutButton } from './WorkoutButton';
import { TemplateGroup } from '../services/templateGroupService';
import '../styles/template-group-editor.css';

interface Candidate {
  id: string;
  name: string;
}

interface Props {
  isOpen: boolean;
  group: TemplateGroup | null;
  candidates: Candidate[];
  selectedTemplateIds: string[];
  onClose: () => void;
  onSave: (name: string, templateIds: string[]) => Promise<string | null>;
}

export function TemplateGroupEditor({ isOpen, group, candidates, selectedTemplateIds, onClose, onSave }: Props) {
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedSignature = selectedTemplateIds.join('\u0000');

  useEffect(() => {
    if (!isOpen) return;
    setName(group?.name ?? '');
    setSelected(new Set(selectedSignature ? selectedSignature.split('\u0000') : []));
    setSaving(false);
    setError(null);
  }, [isOpen, group?.id, group?.name, selectedSignature]);

  const toggle = (id: string) => {
    setSelected(current => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await onSave(name.trim(), candidates.filter(candidate => selected.has(candidate.id)).map(candidate => candidate.id));
    setSaving(false);
    if (result) setError(result);
  };

  const valid = name.trim().length > 0 && name.trim().length <= 100 && (Boolean(group) || selected.size > 0);

  return (
    <Drawer isOpen={isOpen} onClose={saving ? () => undefined : onClose} width={440} tone="library" contentClassName="template-group-editor-host">
      <div className="template-group-editor">
        <header>
          <h2>{group ? 'Edit Template Group' : 'Create Template Group'}</h2>
          <p>Choose templates from this view. A template can belong to one group.</p>
        </header>
        <label className="template-group-editor__name">
          <span>Group name</span>
          <input maxLength={100} value={name} onChange={event => setName(event.target.value)} autoFocus />
        </label>
        <div className="template-group-editor__list" role="group" aria-label="Templates">
          {candidates.map(candidate => (
            <label className="template-group-editor__choice" key={candidate.id} title={candidate.name}>
              <input type="checkbox" checked={selected.has(candidate.id)} onChange={() => toggle(candidate.id)} />
              <span>{candidate.name}</span>
            </label>
          ))}
          {candidates.length === 0 && <p>No templates are available in this view.</p>}
        </div>
        {error && <p className="template-group-editor__error" role="alert">{error}</p>}
        <div className="template-group-editor__footer">
          <WorkoutButton
            label={group ? 'Save Template Group' : 'Create Template Group'}
            icon={<Save size={18} />}
            disabled={!valid}
            loading={saving}
            onClick={() => { void save(); }}
          />
        </div>
      </div>
    </Drawer>
  );
}
