import React, { useEffect, useRef, useState } from 'react';
import { Clock, Pin, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ColorKey, FamilyNote, Member } from '../types';
import { api } from '../api';
import { COLOR_KEYS, getSwatch, type ResolvedTheme } from '../theme';

interface NotesViewProps {
  members: Member[];
  activeTheme: ResolvedTheme;
}

const EXPIRY_OPTIONS = [
  { label: 'No expiry', hours: 0 },
  { label: '7 hours', hours: 7 },
  { label: '12 hours', hours: 12 },
  { label: '24 hours', hours: 24 },
  { label: '3 days', hours: 72 }
];

function formatRemaining(expiresAt: string): string {
  if (!expiresAt) return '';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Expiring soon';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM > 0 ? `${hrs}h ${remM}m left` : `${hrs}h left`;
  return `${Math.ceil(hrs / 24)}d left`;
}

export const NotesView: React.FC<NotesViewProps> = ({ members, activeTheme }) => {
  const [notes, setNotes] = useState<FamilyNote[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [colorKey, setColorKey] = useState<ColorKey>('yellow');
  const [author, setAuthor] = useState('');
  const [pinned, setPinned] = useState(false);
  const [expiresHours, setExpiresHours] = useState(0);

  // Undo deleted note support
  const [deletedNote, setDeletedNote] = useState<FamilyNote | null>(null);
  const undoTimer = useRef<number | null>(null);

  const loadNotes = async () => {
    const data = await api.getNotes();
    setNotes(data);
  };

  useEffect(() => {
    loadNotes();
    const id = setInterval(loadNotes, 60000);
    return () => clearInterval(id);
  }, []);

  const openNew = () => {
    setEditId(null);
    setTitle('');
    setBody('');
    setColorKey('yellow');
    setAuthor(members[0]?.name || '');
    setPinned(false);
    setExpiresHours(0);
    setModalOpen(true);
  };

  const openEdit = (n: FamilyNote) => {
    setEditId(n.id);
    setTitle(n.title);
    setBody(n.body);
    setColorKey(n.color_key || 'yellow');
    setAuthor(n.author || '');
    setPinned(n.pinned);
    setExpiresHours(0);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    if (editId) {
      await api.updateNote(editId, {
        title: title.trim(),
        body: body.trim(),
        color_key: colorKey,
        author,
        pinned
      });
    } else {
      await api.createNote({
        title: title.trim(),
        body: body.trim(),
        color_key: colorKey,
        author,
        pinned,
        expires_hours: expiresHours
      });
    }
    setModalOpen(false);
    await loadNotes();
  };

  const handleTogglePin = async (n: FamilyNote, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.updateNote(n.id, { pinned: !n.pinned });
    await loadNotes();
  };

  const handleDelete = async (n: FamilyNote, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletedNote(n);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setDeletedNote(null), 9000);
    await api.deleteNote(n.id);
    await loadNotes();
  };

  const handleUndoDelete = async () => {
    if (!deletedNote) return;
    const restore = deletedNote;
    setDeletedNote(null);
    await api.createNote({
      title: restore.title,
      body: restore.body,
      color_key: restore.color_key,
      author: restore.author,
      pinned: restore.pinned,
      expires_at: restore.expires_at
    });
    await loadNotes();
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-5 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 max-w-6xl mx-auto">
        <div>
          <h2 className="font-editorial text-[26px] th-ink">Family Notes Board</h2>
          <p className="text-[13px] th-ink-secondary">
            Leave quick reminders, sitter info, or timed notes that clear automatically.
          </p>
        </div>

        <button
          onClick={openNew}
          className="px-4 py-2 rounded-full text-white text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer hover:opacity-95"
          style={{ backgroundColor: 'var(--fab-blue)' }}
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          New Note
        </button>
      </div>

      {notes.length > 0 ? (
        <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {notes.map((n) => {
            const sw = getSwatch(n.color_key, activeTheme);
            const rem = formatRemaining(n.expires_at);
            return (
              <div
                key={n.id}
                onClick={() => openEdit(n)}
                className="group rounded-[22px] p-5 flex flex-col justify-between min-h-[175px] shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:brightness-[0.98] transition-all cursor-pointer"
                style={{ backgroundColor: sw.card }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      {n.title && (
                        <h3
                          className="font-editorial text-[20px] leading-snug"
                          style={{ color: sw.text }}
                        >
                          {n.title}
                        </h3>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleTogglePin(n, e)}
                        title={n.pinned ? 'Unpin note' : 'Pin to top & Today Dashboard'}
                        className={`p-1.5 rounded-lg transition-opacity cursor-pointer ${
                          n.pinned ? 'opacity-100' : 'opacity-40 group-hover:opacity-90'
                        }`}
                        style={{ color: sw.text }}
                      >
                        <Pin className={`w-4 h-4 ${n.pinned ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(n, e)}
                        title="Delete note"
                        className="p-1.5 rounded-lg opacity-0 group-hover:opacity-85 hover:text-rose-600 transition-opacity cursor-pointer"
                        style={{ color: sw.subtext }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p
                    className="text-[14.5px] leading-relaxed whitespace-pre-line font-medium"
                    style={{ color: sw.text }}
                  >
                    {n.body}
                  </p>
                </div>

                <div className="mt-4 pt-2.5 border-t border-black/10 flex items-center justify-between gap-2 text-[11.5px] font-semibold">
                  <span style={{ color: sw.subtext }}>{n.author || 'Family'}</span>
                  {rem && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/10"
                      style={{ color: sw.text }}
                    >
                      <Clock className="w-3 h-3" />
                      {rem}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className="max-w-md mx-auto rounded-3xl border border-dashed p-12 text-center"
          style={{ borderColor: 'var(--border-color)', color: 'var(--ink-muted)' }}
        >
          <p className="text-[14px] font-medium">Your fridge whiteboard is clear!</p>
          <button
            onClick={openNew}
            className="mt-4 px-5 py-2 rounded-full text-white text-[13px] font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--fab-blue)' }}
          >
            + Post First Note
          </button>
        </div>
      )}

      {/* Undo Deleted Note Toast */}
      {deletedNote && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white pl-4 pr-2.5 py-2.5 rounded-full shadow-2xl flex items-center gap-3 text-[13px] font-medium animate-fadeIn">
          <span>Deleted note{deletedNote.title ? ` "${deletedNote.title}"` : ''}</span>
          <button
            onClick={handleUndoDelete}
            className="px-3 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[12.5px] flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Undo
          </button>
        </div>
      )}

      {/* Floating Add Note FAB */}
      <button
        onClick={openNew}
        title="New Note"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* Add / Edit Note Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {editId ? 'Edit Note' : 'New Sticky Note'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Title (optional)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Package arriving, Sitter note..."
                className="w-full px-3.5 py-2 rounded-xl text-[14px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Message
              </label>
              <textarea
                rows={4}
                required
                autoFocus
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a note for the family..."
                className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">From</label>
                <select
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                >
                  <option value="Family">Family</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              {!editId && (
                <div>
                  <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                    Auto-Clear After
                  </label>
                  <select
                    value={expiresHours}
                    onChange={(e) => setExpiresHours(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                  >
                    {EXPIRY_OPTIONS.map((opt) => (
                      <option key={opt.hours} value={opt.hours}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_KEYS.map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    onClick={() => setColorKey(ck)}
                    className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                      colorKey === ck ? 'ring-2 ring-offset-1 ring-sky-500 scale-110' : ''
                    }`}
                    style={{ backgroundColor: getSwatch(ck, activeTheme).card }}
                  />
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-[12.5px] font-semibold cursor-pointer th-ink">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="accent-sky-600"
                />
                Pin to Today
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Save Note
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
