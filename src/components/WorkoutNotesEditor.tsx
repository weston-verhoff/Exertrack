import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, List, ListOrdered, Underline } from 'lucide-react';
import { parseWorkoutNotes, serializeWorkoutNotes } from '../utils/workoutNotes';

const extensions = [StarterKit.configure({
  blockquote: false,
  code: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  italic: false,
  link: false,
  strike: false,
})];

interface Props {
  value?: string | null;
  onChange?: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function WorkoutNotesEditor({ value, onChange, disabled = false, ariaLabel = 'Notes about this workout' }: Props) {
  const normalizedValue = value ?? '';
  const previousPropValue = useRef(normalizedValue);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditor({
    extensions,
    content: parseWorkoutNotes(normalizedValue),
    editable: !disabled,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': ariaLabel,
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current?.(serializeWorkoutNotes(editor.getJSON())),
  });

  useEffect(() => {
    if (!editor || normalizedValue === previousPropValue.current) return;
    previousPropValue.current = normalizedValue;
    if (serializeWorkoutNotes(editor.getJSON()) !== normalizedValue) {
      editor.commands.setContent(parseWorkoutNotes(normalizedValue), { emitUpdate: false });
    }
  }, [editor, normalizedValue]);

  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);

  const controls = [
    { label: 'Bold', icon: <Bold aria-hidden="true" size={18} />, active: editor?.isActive('bold'), action: () => editor?.chain().focus().toggleBold().run() },
    { label: 'Underline', icon: <Underline aria-hidden="true" size={18} />, active: editor?.isActive('underline'), action: () => editor?.chain().focus().toggleUnderline().run() },
    { label: 'Bulleted list', icon: <List aria-hidden="true" size={18} />, active: editor?.isActive('bulletList'), action: () => editor?.chain().focus().toggleBulletList().run() },
    { label: 'Numbered list', icon: <ListOrdered aria-hidden="true" size={18} />, active: editor?.isActive('orderedList'), action: () => editor?.chain().focus().toggleOrderedList().run() },
  ];

  return (
    <div className="workout-details__notes-editor">
      <div className="workout-details__notes-toolbar" role="toolbar" aria-label="Workout note formatting">
        {controls.map(control => (
          <button
            key={control.label}
            type="button"
            aria-label={control.label}
            aria-pressed={Boolean(control.active)}
            title={control.label}
            disabled={disabled || !editor}
            onMouseDown={event => event.preventDefault()}
            onClick={control.action}
          >
            {control.icon}
          </button>
        ))}
      </div>
      <EditorContent editor={editor} className="workout-details__notes-content" />
    </div>
  );
}
