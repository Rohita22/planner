// A note's contents in the editor's format
const KEEP = ['sketch', 'attachedImage']; // drawings and pictures survive a text rewrite

export const paragraphs = (text) => String(text || '').split('\n')
  .map((line) => ({ type: 'paragraph', ...(line && { content: [{ type: 'text', text: line }] }) }));

export const docOf = (content) => content?.doc || { type: 'doc', content: paragraphs(content?.text) };

// Used when the assistant changes a note's text. Notes opened since live typing also
// need the shared document updated (see rewrite in ydoc.js).
export function withText(content, text) {
  if (!content?.doc) return { ...content, text };
  const old = content.text || '';
  const nodes = text.startsWith(old)
    ? [...content.doc.content, ...paragraphs(text.slice(old.length).replace(/^\n/, ''))]
    : [...paragraphs(text), ...content.doc.content.filter((n) => KEEP.includes(n.type))];
  return { ...content, text, doc: { type: 'doc', content: nodes } };
}
