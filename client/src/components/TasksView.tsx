import React, { useEffect, useState } from 'react';
import { Check, Plus, Star, Trash2, X, Pencil } from 'lucide-react';
import type { Member, TaskItem } from '../types';
import { api } from '../api';
import { getSwatch, type ResolvedTheme } from '../theme';
import { toDateStr } from '../utils/date';

interface TasksViewProps {
  focusDate: Date;
  members: Member[];
  selectedMemberIds: number[];
  activeTheme: ResolvedTheme;
  rewardsEnabled: boolean;
  onDataChanged: () => void;
}

const EMOJI_CHOICES = ['✨', '📚', '🐕', '🧺', '📬', '🍽️', '🎹', '🐱', '🫧', '🗑️', '🪴', '🧹', '🛏️', '🥪', '🧼', '✏️'];
const CADENCES = ['Daily', 'Morning', 'Afternoon', 'Evening', 'Weekly'];

export const TasksView: React.FC<TasksViewProps> = ({
  focusDate,
  members,
  selectedMemberIds,
  activeTheme,
  rewardsEnabled,
  onDataChanged
}) => {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('✨');
  const [cadence, setCadence] = useState('Daily');
  const [points, setPoints] = useState(5);
  const [targetMemberIds, setTargetMemberIds] = useState<number[]>([]);

  const dateStr = toDateStr(focusDate);

  const loadTasks = async () => {
    const data = await api.getTasks(dateStr);
    setTasks(data);
  };

  useEffect(() => {
    loadTasks();
  }, [dateStr]);

  const visibleMembers =
    selectedMemberIds.length > 0
      ? members.filter((m) => selectedMemberIds.includes(m.id))
      : members;

  const handleToggle = async (task: TaskItem) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: !t.completed } : t))
    );
    await api.toggleTask(task.id, dateStr);
    onDataChanged();
  };

  const openAddModal = (memberId?: number) => {
    setEditingTaskId(null);
    setTitle('');
    setEmoji('✨');
    setCadence('Daily');
    setPoints(5);
    setTargetMemberIds(memberId ? [memberId] : members[0] ? [members[0].id] : []);
    setModalOpen(true);
  };

  const openEditModal = (task: TaskItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTaskId(task.id);
    setTitle(task.title);
    setEmoji(task.emoji || '✨');
    setCadence(task.cadence || 'Daily');
    setPoints(task.points);
    setTargetMemberIds([task.member_id]);
    setModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || targetMemberIds.length === 0) return;
    if (editingTaskId) {
      await api.updateTask(editingTaskId, {
        member_id: targetMemberIds[0],
        title: title.trim(),
        emoji,
        cadence,
        points
      });
    } else {
      await api.createTask({
        member_ids: targetMemberIds,
        title: title.trim(),
        emoji,
        cadence,
        points
      });
    }
    setModalOpen(false);
    await loadTasks();
    onDataChanged();
  };

  const handleDeleteTask = async () => {
    if (!editingTaskId) return;
    await api.deleteTask(editingTaskId);
    setModalOpen(false);
    await loadTasks();
    onDataChanged();
  };

  return (
    <div
      className="flex-1 overflow-x-auto overflow-y-hidden p-4 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div className="flex gap-3.5 h-full w-full min-w-fit">
        {visibleMembers.map((member) => {
          const sw = getSwatch(member.color_key, activeTheme);
          const memberTasks = tasks.filter((t) => t.member_id === member.id);
          const doneCount = memberTasks.filter((t) => t.completed).length;
          const totalCount = memberTasks.length;
          const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

          return (
            <div
              key={member.id}
              className="flex-1 min-w-[235px] max-w-[340px] h-full rounded-[24px] p-3.5 flex flex-col transition-colors duration-300"
              style={{ backgroundColor: sw.columnBg }}
            >
              {/* Column Header */}
              <div className="flex items-start justify-between gap-2 mb-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-10 h-10 rounded-full text-white font-bold text-[15px] flex items-center justify-center shrink-0 shadow-sm"
                    style={{ backgroundColor: sw.badge }}
                  >
                    {member.avatar || member.initial}
                  </div>
                  <div className="min-w-0">
                    <div
                      className="font-editorial text-[21px] leading-tight truncate"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {member.name}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <div
                        className="w-12 h-1.5 rounded-full overflow-hidden"
                        style={{
                          backgroundColor: activeTheme.isDark
                            ? 'rgba(255,255,255,0.14)'
                            : 'rgba(255,255,255,0.85)'
                        }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: sw.badge }}
                        />
                      </div>
                      <span
                        className="text-[11px] font-semibold tabular-nums"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        {doneCount}/{totalCount}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Star Balance Pill (linked to Rewards tab visibility; banked balance is preserved) */}
                {rewardsEnabled && (
                  <div
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full shadow-[0_1px_2px_rgba(15,23,42,0.08)] shrink-0"
                    style={{ backgroundColor: 'var(--surface-bg)' }}
                  >
                    <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                    <span
                      className="text-[12px] font-bold tabular-nums"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      {member.stars}
                    </span>
                  </div>
                )}
              </div>

              {/* Task Cards Stack */}
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
                {memberTasks.map((task) => (
                  <div
                    key={task.id}
                    onClick={() => handleToggle(task)}
                    className="group rounded-[16px] px-3.5 py-3 flex items-center justify-between gap-2.5 transition-all cursor-pointer select-none shadow-[0_1px_3px_rgba(15,23,42,0.06)] hover:brightness-[0.98]"
                    style={{
                      backgroundColor: task.completed ? sw.card : 'var(--surface-bg)'
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5">
                        <span className="text-[14px] leading-snug shrink-0">{task.emoji}</span>
                        <span
                          className="text-[13.5px] font-semibold leading-snug line-clamp-2"
                          style={{ color: task.completed ? sw.text : 'var(--ink-primary)' }}
                        >
                          {task.title}
                        </span>
                      </div>
                      <div
                        className="text-[11px] font-medium mt-0.5"
                        style={{ color: task.completed ? sw.subtext : 'var(--ink-muted)' }}
                      >
                        {task.cadence}
                      </div>
                      {rewardsEnabled && (
                        <div
                          className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold"
                          style={{
                            backgroundColor: activeTheme.isDark
                              ? 'rgba(0,0,0,0.22)'
                              : 'rgba(255,255,255,0.85)',
                            color: task.completed ? sw.text : 'var(--ink-secondary)'
                          }}
                        >
                          <Star
                            className={`w-3 h-3 ${
                              task.completed ? 'text-amber-400 fill-amber-400' : 'opacity-60'
                            }`}
                          />
                          <span>{task.points}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => openEditModal(task, e)}
                        title="Edit task"
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-black/10 transition-opacity cursor-pointer"
                        style={{ color: task.completed ? sw.subtext : 'var(--ink-muted)' }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      {/* Circular Check Toggle */}
                      <div
                        className="w-6 h-6 rounded-full flex items-center justify-center transition-all"
                        style={
                          task.completed
                            ? { backgroundColor: sw.badge, color: '#ffffff' }
                            : {
                                backgroundColor: 'var(--surface-bg)',
                                border: '2px solid var(--border-color)'
                              }
                        }
                      >
                        {task.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </div>
                  </div>
                ))}

                {memberTasks.length === 0 && (
                  <button
                    onClick={() => openAddModal(member.id)}
                    className="w-full py-6 rounded-2xl border border-dashed text-[12.5px] hover:opacity-80 transition-opacity cursor-pointer"
                    style={{ borderColor: 'var(--border-color)', color: 'var(--ink-muted)' }}
                  >
                    + Add first task for {member.name}
                  </button>
                )}
              </div>

              <button
                onClick={() => openAddModal(member.id)}
                className="mt-3 py-2 rounded-xl text-[12.5px] font-semibold transition-colors cursor-pointer"
                style={{
                  backgroundColor: activeTheme.isDark
                    ? 'rgba(255,255,255,0.08)'
                    : 'rgba(255,255,255,0.7)',
                  color: 'var(--ink-secondary)'
                }}
              >
                + Add task
              </button>
            </div>
          );
        })}
      </div>

      {/* Floating Add FAB */}
      <button
        onClick={() => openAddModal()}
        title="Add Task"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* Add/Edit Task Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveTask}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {editingTaskId ? 'Edit Task' : 'New Task'}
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
                Task Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Walk Dog, Load Dishwasher, Homework..."
                className="w-full px-3.5 py-2.5 rounded-xl focus:outline-none text-[14px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Icon
              </label>
              <div className="flex flex-wrap gap-1.5">
                {EMOJI_CHOICES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-9 h-9 rounded-xl text-[17px] flex items-center justify-center cursor-pointer transition-all ${
                      emoji === em ? 'ring-2 ring-sky-500' : ''
                    }`}
                    style={{ backgroundColor: 'var(--control-bg)' }}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div className={rewardsEnabled ? 'grid grid-cols-2 gap-3' : ''}>
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Schedule
                </label>
                <select
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                >
                  {CADENCES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              {rewardsEnabled && (
                <div>
                  <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                    Star Points
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl text-[13.5px] th-input"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Assign to
              </label>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const sw = getSwatch(m.color_key, activeTheme);
                  const active = targetMemberIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (editingTaskId) {
                          setTargetMemberIds([m.id]);
                        } else {
                          setTargetMemberIds((prev) =>
                            active ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                          );
                        }
                      }}
                      className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer ${
                        active ? 'ring-2 ring-sky-500/60' : 'opacity-45 hover:opacity-75'
                      }`}
                      style={{ backgroundColor: sw.card, color: sw.text }}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {editingTaskId ? (
                <button
                  type="button"
                  onClick={handleDeleteTask}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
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
                  Save Task
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
