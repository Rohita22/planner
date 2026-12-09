'use client';
import { useEffect, useRef } from 'react';
import { fmt } from '@/lib/basics';

// Asked after dragging a weekly event: change one date or the whole series?
export default function MoveDialog({ move, onChoose }) {
  const ref = useRef(null);
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  const weekday = fmt(move.toDate, { weekday: 'long' });
  return (
    <dialog ref={ref} className="ask" onClose={() => onChoose(null)}>
      <h2>Move {move.ev.title}</h2>
      <p className="muted">To {fmt(move.toDate)}, {move.start}{move.end && ` – ${move.end}`}</p>
      <div className="actions">
        <button className="primary" autoFocus onClick={() => onChoose('one')}>Only this date</button>
        <button onClick={() => onChoose('all')}>Every week ({weekday}s)</button>
        <span className="spacer" />
        <button onClick={() => onChoose(null)}>Cancel</button>
      </div>
    </dialog>
  );
}
