// What the tutor reads, and how a lesson is walked through
import { treeIds } from './library';

const BY_EXTENSION = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', heic: 'image/heic',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', py: 'text/plain', java: 'text/plain', c: 'text/plain', cpp: 'text/plain', js: 'text/plain', sql: 'text/plain', ipynb: 'application/json',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
// The type to send, or null if the tutor cannot read this kind of file
const readable = (file) => BY_EXTENSION[file.name.split('.').pop().toLowerCase()]
  || (/^(text\/|image\/(png|jpeg|webp|hei))/.test(file.mime) || file.mime === 'application/pdf' ? file.mime : null);

export const isLesson = (page) => page.content?.kind === 'lesson';

// Every file and note in a course folder, including its subfolders
export function materialsIn(items, folderId) {
  const inside = treeIds(items.folders, folderId);
  const notes = items.pages.filter((p) => inside.has(p.folder_id) && !isLesson(p));
  const files = [
    ...items.files.filter((f) => inside.has(f.folder_id)),
    ...notes.flatMap((p) => p.content?.files || []),
  ];
  return [
    ...files.map((f) => ({ id: f.id, name: f.name, mime: readable(f), size: f.size, path: f.path })),
    ...notes.filter((p) => p.content?.text?.trim()).map((p) => ({ id: p.id, name: `Note: ${p.title}`, text: p.content.text, mime: 'text/plain', size: p.content.text.length })),
  ];
}

// The lesson as a flat list in learning order: overview, then each idea and what is under it
export function steps(lesson) {
  const list = [{ key: 'root', title: lesson.title, lesson: lesson.overview, trail: [] }];
  lesson.branches.forEach((branch, i) => {
    list.push({ key: `${i}`, branch: i, ...branch, trail: [lesson.title] });
    (branch.children || []).forEach((child, j) => list.push({ key: `${i}.${j}`, branch: i, ...child, trail: [lesson.title, branch.title] }));
  });
  return list;
}

// Plain text, for previews
export const lessonText = (lesson) => steps(lesson).map((s) => s.title).slice(1).join(' · ');
