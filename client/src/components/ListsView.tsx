import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ColorKey, CustomList, ListEntry } from '../types';
import { api } from '../api';
import { COLOR_KEYS, getSwatch, type ResolvedTheme } from '../theme';

interface ListsViewProps {
  activeTheme: ResolvedTheme;
}

type UndoAction =
  | {
      type: 'delete-item';
      label: string;
      listId: number;
      item: { text: string; emoji: string; checked: boolean; section: string };
    }
  | {
      type: 'clear-checked';
      label: string;
      listId: number;
      items: { text: string; emoji: string; checked: boolean; section: string }[];
    }
  | {
      type: 'delete-list';
      label: string;
      list: {
        title: string;
        color_key: ColorKey;
        items: { text: string; emoji: string; checked: boolean; section: string }[];
      };
    };

export const ListsView: React.FC<ListsViewProps> = ({ activeTheme }) => {
  const [lists, setLists] = useState<CustomList[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [expandedDone, setExpandedDone] = useState<Record<number, boolean>>({});
  const [newListModal, setNewListModal] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListColor, setNewListColor] = useState<ColorKey>('yellow');

  // Undo history stack + toast banner
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [undoBanner, setUndoBanner] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const bannerTimerRef = useRef<number | null>(null);

  const loadLists = useCallback(async () => {
    const data = await api.getLists();
    setLists(data);
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  const pushUndo = useCallback((action: UndoAction) => {
    setUndoStack((prev) => [...prev.slice(-19), action]);
    setUndoBanner(action.label);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setUndoBanner(null), 10000);
  }, []);

  const handleUndo = useCallback(async () => {
    if (undoing) return;
    const latest = undoStack[undoStack.length - 1];
    if (!latest) return;

    setUndoing(true);
    setUndoStack((prev) => prev.slice(0, -1));
    try {
      if (latest.type === 'delete-item') {
        const added = await api.addListItem(latest.listId, {
          text: latest.item.text,
          emoji: latest.item.emoji,
          section: latest.item.section
        });
        if (latest.item.checked) {
          await api.updateListItem(added.id, { checked: true });
        }
      } else if (latest.type === 'clear-checked') {
        for (const it of latest.items) {
          const added = await api.addListItem(latest.listId, {
            text: it.text,
            emoji: it.emoji,
            section: it.section
          });
          if (it.checked) {
            await api.updateListItem(added.id, { checked: true });
          }
        }
      } else if (latest.type === 'delete-list') {
        const recreated = await api.createList({
          title: latest.list.title,
          color_key: latest.list.color_key
        });
        for (const it of latest.list.items) {
          const added = await api.addListItem(recreated.id, {
            text: it.text,
            emoji: it.emoji,
            section: it.section
          });
          if (it.checked) {
            await api.updateListItem(added.id, { checked: true });
          }
        }
      }
      await loadLists();
      setUndoBanner(null);
    } finally {
      setUndoing(false);
    }
  }, [undoStack, undoing, loadLists]);

  // Support Cmd+Z / Ctrl+Z shortcut to undo deletions!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoStack.length, handleUndo]);

  const handleToggleItem = async (item: ListEntry) => {
    setLists((prev) =>
      prev.map((l) =>
        l.id === item.list_id
          ? {
              ...l,
              items: l.items.map((i) =>
                i.id === item.id ? { ...i, checked: !i.checked } : i
              )
            }
          : l
      )
    );
    await api.updateListItem(item.id, { checked: !item.checked });
  };

  const handleAddItem = async (listId: number, e: React.FormEvent) => {
    e.preventDefault();
    const text = (drafts[listId] || '').trim();
    if (!text) return;
    setDrafts((prev) => ({ ...prev, [listId]: '' }));
    await api.addListItem(listId, { text });
    await loadLists();
  };

  const handleDeleteItem = async (list: CustomList, item: ListEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    pushUndo({
      type: 'delete-item',
      label: `Deleted "${item.text}" from ${list.title}`,
      listId: list.id,
      item: {
        text: item.text,
        emoji: item.emoji,
        checked: item.checked,
        section: item.section
      }
    });
    await api.deleteListItem(item.id);
    await loadLists();
  };

  const handleClearChecked = async (list: CustomList) => {
    const checkedItems = list.items.filter((i) => i.checked);
    if (checkedItems.length === 0) return;
    pushUndo({
      type: 'clear-checked',
      label: `Cleared ${checkedItems.length} completed ${
        checkedItems.length === 1 ? 'item' : 'items'
      } from ${list.title}`,
      listId: list.id,
      items: checkedItems.map((i) => ({
        text: i.text,
        emoji: i.emoji,
        checked: i.checked,
        section: i.section
      }))
    });
    await api.clearCheckedItems(list.id);
    await loadLists();
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListTitle.trim()) return;
    await api.createList({ title: newListTitle.trim(), color_key: newListColor });
    setNewListTitle('');
    setNewListModal(false);
    await loadLists();
  };

  const handleDeleteList = async (list: CustomList) => {
    pushUndo({
      type: 'delete-list',
      label: `Deleted list "${list.title}" (${list.items.length} ${
        list.items.length === 1 ? 'item' : 'items'
      })`,
      list: {
        title: list.title,
        color_key: list.color_key,
        items: list.items.map((i) => ({
          text: i.text,
          emoji: i.emoji,
          checked: i.checked,
          section: i.section
        }))
      }
    });
    await api.deleteList(list.id);
    await loadLists();
  };

  return (
    <div
      className="flex-1 overflow-x-auto overflow-y-hidden p-4 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div className="flex gap-4 h-full w-full min-w-fit">
        {lists.map((list) => {
          const sw = getSwatch(list.color_key, activeTheme);
          const activeItems = list.items.filter((i) => !i.checked);
          const doneItems = list.items.filter((i) => i.checked);
          const showDone = Boolean(expandedDone[list.id]);

          return (
            <div
              key={list.id}
              className="flex-1 min-w-[260px] max-w-[360px] h-full rounded-[24px] p-4 flex flex-col transition-colors duration-300"
              style={{ backgroundColor: sw.columnBg }}
            >
              {/* List Header */}
              <div className="flex items-center justify-between gap-2 mb-3.5 px-1">
                <h2
                  className="font-editorial text-[22px] leading-tight truncate"
                  style={{ color: 'var(--ink-primary)' }}
                >
                  {list.title}
                </h2>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className="min-w-[26px] h-[26px] px-1.5 rounded-full text-white text-[12px] font-bold flex items-center justify-center tabular-nums"
                    style={{ backgroundColor: sw.badge }}
                  >
                    {activeItems.length}
                  </span>
                  <button
                    onClick={() => handleDeleteList(list)}
                    title={`Delete ${list.title} (can be undone)`}
                    aria-label={`Delete ${list.title}`}
                    className="p-1 rounded-lg hover:text-rose-500 hover:bg-black/5 transition-colors cursor-pointer"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Active Items */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                {activeItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleToggleItem(item)}
                    className="group rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-all hover:brightness-[0.97]"
                    style={{ backgroundColor: sw.itemBg }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.emoji && <span className="text-[15px] leading-none">{item.emoji}</span>}
                      <span
                        className="text-[13.5px] font-medium truncate"
                        style={{ color: sw.text }}
                      >
                        {item.text}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Delete ${item.text}`}
                        title="Delete item"
                        onClick={(e) => handleDeleteItem(list, item, e)}
                        className="opacity-0 group-hover:opacity-100 hover:text-rose-500 p-0.5 transition-opacity cursor-pointer"
                        style={{ color: sw.subtext }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      {/* Crisp Rounded Square Checkbox */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={false}
                        aria-label={`Check off ${item.text}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleItem(item);
                        }}
                        className="w-6 h-6 rounded-[7px] shadow-[0_1px_2px_rgba(15,23,42,0.12)] flex items-center justify-center cursor-pointer"
                        style={{
                          backgroundColor: activeTheme.isDark ? 'rgba(255,255,255,0.14)' : '#ffffff'
                        }}
                      />
                    </div>
                  </div>
                ))}

                {activeItems.length === 0 && (
                  <div className="py-6 text-center text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
                    All caught up!
                  </div>
                )}

                {/* Collapsible Completed Section */}
                {doneItems.length > 0 && (
                  <div
                    className="pt-3 mt-2 border-t"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div className="flex items-center justify-between px-1 mb-2">
                      <button
                        onClick={() =>
                          setExpandedDone((prev) => ({ ...prev, [list.id]: !showDone }))
                        }
                        className="flex items-center gap-1.5 text-[12.5px] font-semibold cursor-pointer"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        <span>Completed</span>
                        <span
                          className="w-5 h-5 rounded-full text-white text-[10.5px] font-bold flex items-center justify-center"
                          style={{ backgroundColor: sw.badge, opacity: 0.75 }}
                        >
                          {doneItems.length}
                        </span>
                        {showDone ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {showDone && (
                        <button
                          onClick={() => handleClearChecked(list)}
                          className="text-[11px] font-semibold hover:text-rose-500 cursor-pointer"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    {showDone && (
                      <div className="space-y-1.5">
                        {doneItems.map((item) => (
                          <div
                            key={item.id}
                            onClick={() => handleToggleItem(item)}
                            className="group rounded-[12px] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer opacity-70 hover:opacity-95"
                            style={{ backgroundColor: 'var(--surface-bg)' }}
                          >
                            <span
                              className="text-[13px] line-through truncate"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              {item.emoji ? `${item.emoji} ` : ''}
                              {item.text}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                aria-label={`Delete ${item.text}`}
                                onClick={(e) => handleDeleteItem(list, item, e)}
                                className="opacity-0 group-hover:opacity-100 hover:text-rose-500 p-0.5 cursor-pointer"
                                style={{ color: 'var(--ink-muted)' }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                              <div
                                className="w-5 h-5 rounded-[6px] text-white flex items-center justify-center"
                                style={{ backgroundColor: sw.badge }}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Quick Inline Add Item */}
              <form onSubmit={(e) => handleAddItem(list.id, e)} className="mt-3 flex gap-1.5">
                <input
                  type="text"
                  value={drafts[list.id] || ''}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [list.id]: e.target.value }))}
                  placeholder="Add item..."
                  className="flex-1 px-3 py-2 rounded-xl focus:outline-none text-[13px] th-input"
                />
                <button
                  type="submit"
                  className="w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 hover:opacity-90 cursor-pointer"
                  style={{ backgroundColor: sw.badge }}
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                </button>
              </form>
            </div>
          );
        })}
      </div>

      {/* Persistent Undo Pill when history exists & toast dismissed */}
      {undoStack.length > 0 && !undoBanner && (
        <button
          onClick={handleUndo}
          disabled={undoing}
          title="Undo last list deletion (⌘Z / Ctrl+Z)"
          className="fixed bottom-6 right-24 px-4 h-11 rounded-full shadow-lg border flex items-center gap-2 text-[13px] font-semibold hover:scale-105 active:scale-95 transition-all z-30 cursor-pointer"
          style={{
            backgroundColor: 'var(--surface-bg)',
            borderColor: 'var(--border-color)',
            color: 'var(--ink-primary)'
          }}
        >
          <RotateCcw className="w-4 h-4 text-sky-500" />
          <span>Undo ({undoStack.length})</span>
        </button>
      )}

      {/* Prominent Undo Toast Banner after deleting an item or list */}
      {undoBanner && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white pl-4 pr-2.5 py-2.5 rounded-full shadow-2xl flex items-center gap-3 text-[13px] font-medium animate-fadeIn">
          <span>{undoBanner}</span>
          <button
            onClick={handleUndo}
            disabled={undoing}
            className="px-3 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[12.5px] flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {undoing ? 'Restoring...' : 'Undo'}
          </button>
          <button
            onClick={() => setUndoBanner(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Add List FAB */}
      <button
        onClick={() => setNewListModal(true)}
        title="New List"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* Create New List Modal */}
      {newListModal && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setNewListModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateList}
            className="rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">New List</h2>
              <button
                type="button"
                onClick={() => setNewListModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                List Title
              </label>
              <input
                type="text"
                required
                autoFocus
                value={newListTitle}
                onChange={(e) => setNewListTitle(e.target.value)}
                placeholder="Costco Run, Home Projects, Movies..."
                className="w-full px-3.5 py-2.5 rounded-xl focus:outline-none text-[14px] th-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                List Color
              </label>
              <div className="flex flex-wrap gap-2">
                {COLOR_KEYS.map((ck) => {
                  const sw = getSwatch(ck, activeTheme);
                  return (
                    <button
                      key={ck}
                      type="button"
                      onClick={() => setNewListColor(ck)}
                      className={`w-8 h-8 rounded-full cursor-pointer transition-transform ${
                        newListColor === ck ? 'ring-2 ring-offset-2 ring-sky-500 scale-110' : ''
                      }`}
                      style={{ backgroundColor: sw.card }}
                      title={sw.label}
                    />
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewListModal(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Create List
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
