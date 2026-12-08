import { JSONContent } from '@tiptap/core';

const RICH_NOTE_PREFIX = 'iwyn-richtext-v1:';
const SUPPORTED_MARKS = new Set(['bold', 'underline']);

const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: text ? [{ type: 'text', text }] : [],
});

const plainTextDocument = (text: string): JSONContent => ({
  type: 'doc',
  content: text.replace(/\r\n?/g, '\n').split('\n').map(paragraph),
});

function sanitizeNode(value: unknown, depth = 0): JSONContent | null {
  if (!value || typeof value !== 'object' || depth > 20) return null;
  const node = value as JSONContent;
  const children = Array.isArray(node.content)
    ? node.content.map(child => sanitizeNode(child, depth + 1)).filter((child): child is JSONContent => child !== null)
    : [];

  switch (node.type) {
    case 'doc':
      return { type: 'doc', content: children.filter(child => ['paragraph', 'bulletList', 'orderedList'].includes(child.type ?? '')) };
    case 'paragraph':
      return { type: 'paragraph', content: children.filter(child => ['text', 'hardBreak'].includes(child.type ?? '')) };
    case 'text':
      if (typeof node.text !== 'string') return null;
      return {
        type: 'text',
        text: node.text,
        marks: Array.isArray(node.marks)
          ? node.marks.filter(mark => SUPPORTED_MARKS.has(mark.type)).map(mark => ({ type: mark.type }))
          : undefined,
      };
    case 'hardBreak':
      return { type: 'hardBreak' };
    case 'bulletList':
      return { type: 'bulletList', content: children.filter(child => child.type === 'listItem') };
    case 'orderedList': {
      const start = Number(node.attrs?.start);
      return {
        type: 'orderedList',
        attrs: Number.isSafeInteger(start) && start > 1 ? { start } : undefined,
        content: children.filter(child => child.type === 'listItem'),
      };
    }
    case 'listItem':
      return { type: 'listItem', content: children.filter(child => ['paragraph', 'bulletList', 'orderedList'].includes(child.type ?? '')) };
    default:
      return null;
  }
}

export function parseWorkoutNotes(value: string | null | undefined): JSONContent {
  if (!value) return plainTextDocument('');
  if (!value.startsWith(RICH_NOTE_PREFIX)) return plainTextDocument(value);

  try {
    const parsed = sanitizeNode(JSON.parse(value.slice(RICH_NOTE_PREFIX.length)));
    if (parsed?.type === 'doc') return parsed;
  } catch { /* Preserve malformed data as visible text rather than losing it. */ }
  return plainTextDocument(value);
}

export function serializeWorkoutNotes(document: JSONContent): string {
  const clean = sanitizeNode(document);
  if (!clean || clean.type !== 'doc') return '';
  if (!workoutNotesToText(RICH_NOTE_PREFIX + JSON.stringify(clean)).trim()) return '';
  return RICH_NOTE_PREFIX + JSON.stringify(clean);
}

function inlineText(nodes: JSONContent[] = []): string {
  return nodes.map(node => node.type === 'hardBreak' ? '\n' : node.text ?? '').join('');
}

function blockLines(nodes: JSONContent[] = [], depth = 0): string[] {
  const lines: string[] = [];
  nodes.forEach(node => {
    if (node.type === 'paragraph') {
      lines.push(inlineText(node.content));
      return;
    }
    if (node.type !== 'bulletList' && node.type !== 'orderedList') return;
    const start = Number(node.attrs?.start) || 1;
    (node.content ?? []).forEach((item, index) => {
      const prefix = node.type === 'orderedList' ? `${start + index}. ` : '- ';
      const indentation = '  '.repeat(depth);
      const paragraphs = (item.content ?? []).filter(child => child.type === 'paragraph');
      lines.push(indentation + prefix + inlineText(paragraphs[0]?.content));
      paragraphs.slice(1).forEach(paragraphNode => lines.push(indentation + ' '.repeat(prefix.length) + inlineText(paragraphNode.content)));
      (item.content ?? []).filter(child => child.type === 'bulletList' || child.type === 'orderedList')
        .forEach(list => lines.push(...blockLines([list], depth + 1)));
    });
  });
  return lines;
}

export function workoutNotesToText(value: string | null | undefined): string {
  if (!value) return '';
  if (!value.startsWith(RICH_NOTE_PREFIX)) return value.replace(/\r\n?/g, '\n');
  const document = parseWorkoutNotes(value);
  if (document.type !== 'doc') return value;
  return blockLines(document.content).join('\n');
}
