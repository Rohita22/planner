// A note as a shared document that two people can change at once without overwriting each other
import { prosemirrorJSONToYXmlFragment, updateYFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { docOf } from './doc';

export const toBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export const strokesOf = (ydoc, id) => ydoc.getArray(`sketch:${id}`);

const eachSketch = (node, visit) => {
  if (node.type === 'sketch') visit(node);
  node.content?.forEach((child) => eachSketch(child, visit));
};

// Turns a note written before live typing into a shared document. The result is the same
// every time for the same note, so two people doing it at once cannot duplicate the text.
export function seed(schema, title, content) {
  const ydoc = new Y.Doc();
  ydoc.clientID = 1;
  const json = structuredClone(docOf(content));
  let count = 0;
  ydoc.transact(() => {
    eachSketch(json, (node) => {
      const { id = `s${count}`, strokes = [] } = node.attrs || {};
      count += 1;
      if (strokes.length) strokesOf(ydoc, id).push(strokes);
      node.attrs = { ...node.attrs, id, strokes: [] };
    });
    prosemirrorJSONToYXmlFragment(schema, json, ydoc.getXmlFragment('default'));
    ydoc.getMap('meta').set('title', title || 'Untitled');
    for (const file of content?.files || []) ydoc.getMap('files').set(file.id, file);
  });
  const update = Y.encodeStateAsUpdate(ydoc);
  ydoc.destroy();
  return update;
}

// A plain copy of the shared document, used for previews, search, copies and the assistant
export function snapshot(schema, ydoc) {
  const doc = yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment('default'));
  eachSketch(doc, (node) => { node.attrs = { ...node.attrs, strokes: strokesOf(ydoc, node.attrs.id).toArray() }; });
  const node = schema.nodeFromJSON(doc);
  return {
    doc,
    text: node.textBetween(0, node.content.size, '\n'),
    files: [...ydoc.getMap('files').values()],
    title: ydoc.getMap('meta').get('title') || 'Untitled',
  };
}

// A rename made from the folder list
export function retitle(state, title) {
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, fromBase64(state));
  ydoc.getMap('meta').set('title', title);
  const next = toBase64(Y.encodeStateAsUpdate(ydoc));
  ydoc.destroy();
  return next;
}

// Applies a change made outside the editor (the assistant) to the shared document
export function rewrite(schema, state, title, doc) {
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, fromBase64(state));
  const json = structuredClone(doc);
  eachSketch(json, (node) => { node.attrs = { ...node.attrs, strokes: [] }; });
  ydoc.transact(() => {
    updateYFragment(ydoc, ydoc.getXmlFragment('default'), schema.nodeFromJSON(json), { mapping: new Map(), isOMark: new Map() });
    ydoc.getMap('meta').set('title', title);
  });
  const next = toBase64(Y.encodeStateAsUpdate(ydoc));
  ydoc.destroy();
  return next;
}
