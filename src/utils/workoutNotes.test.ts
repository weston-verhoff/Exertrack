import { parseWorkoutNotes, serializeWorkoutNotes, workoutNotesToText } from './workoutNotes';

test('loads legacy plain notes as literal text, including markup-like text', () => {
  const document = parseWorkoutNotes('<b>Bench</b>\n12 reps');
  expect(document.content?.map(node => node.content?.[0]?.text)).toEqual(['<b>Bench</b>', '12 reps']);
});

test('stores supported formatting and exports readable list markers', () => {
  const stored = serializeWorkoutNotes({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Strong', marks: [{ type: 'bold' }, { type: 'underline' }] }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Add weight' }] }] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Warm up' }] }] }] },
    ],
  });

  expect(stored).toMatch(/^iwyn-richtext-v1:/);
  expect(parseWorkoutNotes(stored).content?.[0]?.content?.[0]?.marks).toEqual([{ type: 'bold' }, { type: 'underline' }]);
  expect(workoutNotesToText(stored)).toBe('Strong\n- Add weight\n1. Warm up');
});

test('drops unsupported marks and preserves malformed rich data as visible text', () => {
  const stored = serializeWorkoutNotes({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'No links', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }] }] });
  expect(parseWorkoutNotes(stored).content?.[0]?.content?.[0]?.marks).toEqual([]);
  expect(workoutNotesToText('iwyn-richtext-v1:{invalid')).toBe('iwyn-richtext-v1:{invalid');
});
