import React, { useEffect, useState } from 'react';
import { Gift, Plus, Star, Trash2, X, CheckCircle2 } from 'lucide-react';
import type { Member, RewardItem, RewardRedemption } from '../types';
import { api } from '../api';
import { getSwatch, type ResolvedTheme } from '../theme';

interface RewardsViewProps {
  members: Member[];
  activeTheme: ResolvedTheme;
  onDataChanged: () => void;
}

const REWARD_EMOJIS = ['🎮', '🎬', '🌙', '🍕', '🍦', '🎟️', '🎁', '🎨', '🚲', '📖', '🧁', '🎡'];

export const RewardsView: React.FC<RewardsViewProps> = ({
  members,
  activeTheme,
  onDataChanged
}) => {
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('🎁');
  const [cost, setCost] = useState(25);
  const [description, setDescription] = useState('');

  const loadRewards = async () => {
    const data = await api.getRewards();
    setRewards(data.rewards);
    setRedemptions(data.redemptions);
  };

  useEffect(() => {
    loadRewards();
  }, []);

  useEffect(() => {
    if (!selectedMemberId && members.length > 0) {
      setSelectedMemberId(members[0].id);
    }
  }, [members, selectedMemberId]);

  const activeMember = members.find((m) => m.id === selectedMemberId) || members[0];

  const handleRedeem = async (reward: RewardItem) => {
    if (!activeMember) return;
    try {
      await api.redeemReward(reward.id, activeMember.id);
      setToast(`${activeMember.name} redeemed "${reward.title}"!`);
      setTimeout(() => setToast(''), 3200);
      await loadRewards();
      onDataChanged();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Not enough stars yet');
      setTimeout(() => setToast(''), 3200);
    }
  };

  const handleCreateReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await api.createReward({ title: title.trim(), emoji, cost, description });
    setTitle('');
    setDescription('');
    setCost(25);
    setAddOpen(false);
    await loadRewards();
  };

  const handleDeleteReward = async (id: number) => {
    await api.deleteReward(id);
    await loadRewards();
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-5 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {toast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-[13px] font-semibold animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-amber-400" />
          {toast}
        </div>
      )}

      {/* Member Star Wallets */}
      <div className="mb-6">
        <div className="mb-3">
          <h2 className="font-editorial text-[26px] th-ink">Star Rewards</h2>
          <p className="text-[13px] th-ink-secondary">
            Select a family member to see which rewards they can redeem with earned stars.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {members.map((m) => {
            const sw = getSwatch(m.color_key, activeTheme);
            const selected = activeMember?.id === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setSelectedMemberId(m.id)}
                className={`rounded-2xl p-3.5 text-left transition-all cursor-pointer flex items-center justify-between ${
                  selected ? 'ring-2 ring-sky-500/60 shadow-sm' : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: sw.columnBg }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-9 h-9 rounded-full text-white font-bold text-[14px] flex items-center justify-center shrink-0"
                    style={{ backgroundColor: sw.badge }}
                  >
                    {m.initial}
                  </span>
                  <div className="min-w-0">
                    <div className="font-editorial text-[18px] leading-tight truncate th-ink">
                      {m.name}
                    </div>
                    <div className="text-[11px] font-medium th-ink-muted">Star balance</div>
                  </div>
                </div>
                <div
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full shadow-xs"
                  style={{ backgroundColor: 'var(--surface-bg)' }}
                >
                  <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                  <span className="text-[13px] font-bold tabular-nums th-ink">{m.stars}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Rewards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {rewards.map((reward) => {
          const canAfford = activeMember ? activeMember.stars >= reward.cost : false;
          const pct = activeMember
            ? Math.min(100, Math.round((activeMember.stars / reward.cost) * 100))
            : 0;
          return (
            <div
              key={reward.id}
              className="rounded-2xl border p-4 flex flex-col justify-between gap-3 hover:shadow-sm transition-shadow"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border-color)'
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/20 flex items-center justify-center text-[24px] shrink-0">
                    {reward.emoji}
                  </div>
                  <div>
                    <h3 className="font-semibold text-[15px] leading-snug th-ink">
                      {reward.title}
                    </h3>
                    {reward.description && (
                      <p className="text-[12.5px] mt-0.5 th-ink-secondary">{reward.description}</p>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteReward(reward.id)}
                  className="hover:text-rose-500 p-1 cursor-pointer th-ink-muted"
                  title="Delete reward"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-500 bg-amber-500/15 px-2.5 py-0.5 rounded-full">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {reward.cost} stars
                  </span>
                  {activeMember && (
                    <span className="font-medium th-ink-secondary">
                      {canAfford
                        ? 'Ready to redeem!'
                        : `${reward.cost - activeMember.stars} more needed`}
                    </span>
                  )}
                </div>

                <div
                  className="h-1.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--control-bg)' }}
                >
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <button
                  disabled={!canAfford}
                  onClick={() => handleRedeem(reward)}
                  className={`w-full py-2 rounded-xl text-[13px] font-semibold transition-all flex items-center justify-center gap-1.5 ${
                    canAfford ? 'text-white cursor-pointer hover:opacity-95' : 'opacity-45 cursor-not-allowed th-control'
                  }`}
                  style={canAfford ? { backgroundColor: 'var(--fab-blue)' } : undefined}
                >
                  <Gift className="w-4 h-4" />
                  Redeem for {activeMember?.name || 'Member'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Redemptions */}
      {redemptions.length > 0 && (
        <div className="border-t pt-5" style={{ borderColor: 'var(--border-color)' }}>
          <h3 className="font-editorial text-[20px] mb-3 th-ink">Recent Redemptions</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {redemptions.map((r) => {
              const sw = getSwatch(r.member_color, activeTheme);
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border-color)'
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: sw.badge }}
                    >
                      {r.member_initial}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate th-ink">
                        {r.reward_title}
                      </div>
                      <div className="text-[11px] th-ink-muted">{r.member_name}</div>
                    </div>
                  </div>
                  <span className="text-[12px] font-bold text-amber-500 flex items-center gap-0.5 shrink-0">
                    -{r.cost} ★
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Add Reward FAB */}
      <button
        onClick={() => setAddOpen(true)}
        title="Add Reward"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {addOpen && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setAddOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateReward}
            className="rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">New Reward</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">Title</label>
              <input
                type="text"
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ice Cream Trip, Extra Gaming Time..."
                className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Icon
              </label>
              <div className="flex flex-wrap gap-1.5">
                {REWARD_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-9 h-9 rounded-xl text-[18px] cursor-pointer ${
                      emoji === em ? 'ring-2 ring-amber-400' : ''
                    }`}
                    style={{ backgroundColor: 'var(--control-bg)' }}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Star Cost
              </label>
              <input
                type="number"
                min={1}
                value={cost}
                onChange={(e) => setCost(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl text-[14px] th-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Description (optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Any details or rules..."
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Save Reward
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
