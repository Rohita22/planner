'use client';
// Two things a note can hold besides text: a handwriting space and a picture
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { createContext, useContext, useEffect, useState } from 'react';
import { strokesOf } from '@/lib/ydoc';
import { InkLayer, InkTools, startingTool } from './Ink';
import { useLink } from './files';

export const NoteContext = createContext(null);

// Strokes live in the shared document, so two people can write on one sketch at once
function useStrokes(ydoc, id) {
  const [strokes, setStrokes] = useState(() => strokesOf(ydoc, id).toArray());
  useEffect(() => {
    const array = strokesOf(ydoc, id);
    const read = () => setStrokes(array.toArray());
    read();
    array.observe(read);
    return () => array.unobserve(read);
  }, [ydoc, id]);

  // Removes and adds only what changed, leaving other people's strokes alone
  const change = (before, after) => {
    const array = strokesOf(ydoc, id);
    ydoc.transact(() => {
      const gone = new Set(before.filter((s) => !after.includes(s)));
      for (let i = array.length - 1; i >= 0; i--) if (gone.has(array.get(i))) array.delete(i);
      const added = after.filter((s) => !before.includes(s));
      if (added.length) array.push(added);
    });
  };
  return [strokes, change];
}

function SketchView({ node, updateAttributes, deleteNode }) {
  const { id, height } = node.attrs;
  const { ydoc, canWrite, fresh } = useContext(NoteContext);
  const [strokes, change] = useStrokes(ydoc, id);
  const [writing, setWriting] = useState(() => fresh.has(id));
  const [settings, setSettings] = useState(startingTool);
  const [history, setHistory] = useState([]); // your own strokes only

  const draw = (next) => {
    setHistory((h) => [...h.slice(-50), { added: next.filter((s) => !strokes.includes(s)), removed: strokes.filter((s) => !next.includes(s)) }]);
    change(strokes, next);
  };
  const undo = () => {
    const last = history.at(-1);
    change(strokes, [...strokes.filter((s) => !last.added.includes(s)), ...last.removed]);
    setHistory((h) => h.slice(0, -1));
  };
  const toggle = () => { fresh.delete(id); setWriting(!writing); };
  const on = writing && canWrite;

  return (
    <NodeViewWrapper className={`sketch ${on ? 'writing' : ''}`} contentEditable={false}>
      {canWrite && (
        <div className="sketch-bar">
          {on && <InkTools settings={settings} onSettings={setSettings} onUndo={undo} canUndo={history.length > 0} />}
          <span className="spacer" />
          {on && <button type="button" onClick={() => updateAttributes({ height: height + 300 })}>More space</button>}
          <button type="button" className={on ? 'primary' : ''} onClick={toggle}>{on ? 'Done' : '✎ Write'}</button>
          <button type="button" className="danger" aria-label="Delete sketch" onClick={() => { if (!strokes.length || confirm('Delete this handwriting?')) deleteNode(); }}>✕</button>
        </div>
      )}
      <div className="paper ruled" style={{ aspectRatio: `1000 / ${height}` }}>
        <InkLayer strokes={strokes} height={height} settings={on ? settings : null} onChange={draw} />
      </div>
    </NodeViewWrapper>
  );
}

export const Sketch = Node.create({
  name: 'sketch',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({
    id: { default: 's0', parseHTML: (el) => el.dataset.id || 's0', renderHTML: ({ id }) => ({ 'data-id': id }) },
    // Only filled in saved snapshots; the live strokes are in the shared document
    strokes: {
      default: [],
      parseHTML: (el) => { try { return JSON.parse(el.dataset.strokes || '[]'); } catch { return []; } },
      renderHTML: ({ strokes }) => ({ 'data-strokes': JSON.stringify(strokes) }),
    },
    height: { default: 600, parseHTML: (el) => Number(el.dataset.height) || 600, renderHTML: ({ height }) => ({ 'data-height': height }) },
  }),
  parseHTML: () => [{ tag: 'div[data-sketch]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-sketch': '' })],
  // The editor leaves clicks and pen strokes inside the sketch alone
  addNodeView: () => ReactNodeViewRenderer(SketchView, { stopEvent: () => true }),
});

function ImageView({ node, deleteNode }) {
  const { files, annotate, canWrite } = useContext(NoteContext);
  const file = files.find((f) => f.id === node.attrs.fileId);
  const url = useLink(file?.path);
  const [ratio, setRatio] = useState(0);

  return (
    <NodeViewWrapper className="inline-image" contentEditable={false}>
      <div className="paper">
        {url && <img src={url} alt={file.name} draggable={false} onLoad={(e) => setRatio(e.target.naturalHeight / e.target.naturalWidth)} />}
        {ratio > 0 && <InkLayer strokes={file.annotations?.pages?.[1]} height={1000 * ratio} settings={null} />}
        {!file && <p className="muted">This picture is no longer available.</p>}
      </div>
      <div className="image-bar">
        {file && <button type="button" onClick={() => annotate(file)}>{canWrite ? '✎ Write on it' : 'Open'}</button>}
        {canWrite && <button type="button" className="danger" aria-label="Remove picture from note" onClick={deleteNode}>✕</button>}
      </div>
    </NodeViewWrapper>
  );
}

export const AttachedImage = Node.create({
  name: 'attachedImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ fileId: { default: null, parseHTML: (el) => el.dataset.file, renderHTML: ({ fileId }) => ({ 'data-file': fileId }) } }),
  parseHTML: () => [{ tag: 'div[data-file]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
  addNodeView: () => ReactNodeViewRenderer(ImageView, { stopEvent: () => true }),
});
