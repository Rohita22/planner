// Everything a note can contain
import { getSchema } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { AttachedImage, Sketch } from './noteNodes';

export const noteExtensions = ({ live = false } = {}) => [
  // With a shared document, undo is handled by the collaboration part
  StarterKit.configure({ link: { openOnClick: true }, ...(live && { undoRedo: false }) }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  Placeholder.configure({ placeholder: 'Start writing… paste a screenshot, or press Handwriting to use your pen.' }),
  Sketch,
  AttachedImage,
];

let schema;
export const noteSchema = () => (schema ||= getSchema(noteExtensions()));
