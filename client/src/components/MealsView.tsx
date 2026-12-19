import React, { useEffect, useMemo, useState } from 'react';
import { Plus, ShoppingCart, Trash2, X, Check } from 'lucide-react';
import type { ColorKey, MealEntry, Recipe } from '../types';
import { api } from '../api';
import { getSwatch, type ResolvedTheme } from '../theme';
import { addDays, startOfWeek, toDateStr } from '../utils/date';

interface MealsViewProps {
  focusDate: Date;
  weekStartsOn: number;
  activeTheme: ResolvedTheme;
}

const SLOTS: { key: MealEntry['meal_type']; label: string; colorKey: ColorKey }[] = [
  { key: 'breakfast', label: 'Breakfast', colorKey: 'yellow' },
  { key: 'lunch', label: 'Lunch', colorKey: 'green' },
  { key: 'dinner', label: 'Dinner', colorKey: 'orange' },
  { key: 'snack', label: 'Snack', colorKey: 'purple' }
];

const MEAL_EMOJIS = ['🍳', '🥞', '🫐', '🥪', '🥗', '🌯', '🌮', '🍕', '🍝', '🐟', '🍗', '🍔', '🍲', '🍜', '🍎'];

export const MealsView: React.FC<MealsViewProps> = ({
  focusDate,
  weekStartsOn,
  activeTheme
}) => {
  const [meals, setMeals] = useState<MealEntry[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [editingSlot, setEditingSlot] = useState<{
    date: string;
    mealType: MealEntry['meal_type'];
    existing?: MealEntry;
  } | null>(null);

  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('🍽️');
  const [recipeId, setRecipeId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [toast, setToast] = useState('');

  const weekDays = useMemo(() => {
    const start = startOfWeek(focusDate, weekStartsOn);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [focusDate, weekStartsOn]);

  const startStr = toDateStr(weekDays[0]);
  const endStr = toDateStr(weekDays[6]);
  const todayStr = toDateStr(new Date());

  const loadData = async () => {
    const [m, r] = await Promise.all([api.getMeals(startStr, endStr), api.getRecipes()]);
    setMeals(m);
    setRecipes(r);
  };

  useEffect(() => {
    loadData();
  }, [startStr, endStr]);

  const openSlot = (date: string, mealType: MealEntry['meal_type'], existing?: MealEntry) => {
    setEditingSlot({ date, mealType, existing });
    setTitle(existing?.title || '');
    setEmoji(existing?.emoji || '🍽️');
    setRecipeId(existing?.recipe_id ?? null);
    setNotes(existing?.notes || '');
  };

  const handlePickRecipe = (r: Recipe) => {
    setTitle(r.title);
    setEmoji(r.emoji || '🍽️');
    setRecipeId(r.id);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlot || !title.trim()) return;
    await api.saveMeal({
      meal_date: editingSlot.date,
      meal_type: editingSlot.mealType,
      title: title.trim(),
      emoji,
      recipe_id: recipeId,
      notes
    });
    setEditingSlot(null);
    await loadData();
  };

  const handleDelete = async () => {
    if (!editingSlot?.existing?.id) return;
    await api.deleteMeal(editingSlot.existing.id);
    setEditingSlot(null);
    await loadData();
  };

  const handleSendToGroceries = async (rid: number) => {
    const res = await api.recipeToGrocery(rid);
    setToast(`Added ${res.added} ingredients to ${res.list_title}`);
    setTimeout(() => setToast(''), 3000);
  };

  return (
    <div
      className="flex-1 overflow-auto p-4 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {toast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-[13px] font-semibold animate-fadeIn">
          <Check className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      <div className="min-w-[920px] grid grid-cols-[96px_repeat(7,1fr)] gap-2">
        {/* Top Weekday Headers */}
        <div />
        {weekDays.map((d) => {
          const dStr = toDateStr(d);
          const isToday = dStr === todayStr;
          return (
            <div key={dStr} className="pb-2 text-center">
              <div className="inline-flex items-center gap-1.5">
                <span className="font-editorial text-[20px] th-ink">
                  {d.toLocaleDateString('en-US', { weekday: 'short' })}
                </span>
                {isToday ? (
                  <span
                    className="w-6 h-6 rounded-full text-white text-[12.5px] font-semibold flex items-center justify-center"
                    style={{ backgroundColor: 'var(--today-coral)' }}
                  >
                    {d.getDate()}
                  </span>
                ) : (
                  <span className="font-editorial text-[20px] th-ink-muted">{d.getDate()}</span>
                )}
              </div>
            </div>
          );
        })}

        {/* Meal Rows */}
        {SLOTS.map((slot) => {
          const sw = getSwatch(slot.colorKey, activeTheme);
          return (
            <React.Fragment key={slot.key}>
              <div className="flex items-center pr-2">
                <span className="font-editorial text-[17px] th-ink-secondary">{slot.label}</span>
              </div>

              {weekDays.map((d) => {
                const dStr = toDateStr(d);
                const meal = meals.find(
                  (m) => m.meal_date === dStr && m.meal_type === slot.key
                );
                return (
                  <div
                    key={`${slot.key}-${dStr}`}
                    onClick={() => openSlot(dStr, slot.key, meal)}
                    className="min-h-[112px] rounded-[18px] p-3 flex flex-col justify-between cursor-pointer transition-all hover:brightness-[0.97]"
                    style={{ backgroundColor: meal ? sw.card : sw.columnBg }}
                  >
                    {meal ? (
                      <>
                        <div>
                          <div className="text-[20px] leading-none mb-1.5">{meal.emoji}</div>
                          <div
                            className="text-[13px] font-semibold leading-snug line-clamp-2"
                            style={{ color: sw.text }}
                          >
                            {meal.title}
                          </div>
                          {meal.notes && (
                            <div
                              className="text-[11px] mt-1 line-clamp-1"
                              style={{ color: sw.subtext }}
                            >
                              {meal.notes}
                            </div>
                          )}
                        </div>
                        {meal.recipe_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSendToGroceries(meal.recipe_id!);
                            }}
                            title="Add recipe ingredients to Grocery List"
                            className="self-end mt-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                            style={{
                              backgroundColor: activeTheme.isDark
                                ? 'rgba(0,0,0,0.28)'
                                : 'rgba(255,255,255,0.85)',
                              color: sw.text
                            }}
                          >
                            <ShoppingCart className="w-3 h-3" />
                            Groceries
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="flex-1 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                        <span
                          className="text-[11.5px] font-semibold flex items-center gap-1"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          <Plus className="w-3.5 h-3.5" /> Plan
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </React.Fragment>
          );
        })}
      </div>

      {/* Meal Slot Editor Modal */}
      {editingSlot && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setEditingSlot(null)}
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
              <div>
                <h2 className="font-editorial text-[24px] capitalize th-ink">
                  {editingSlot.mealType}
                </h2>
                <p className="text-[12px] th-ink-muted">{editingSlot.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {recipes.length > 0 && (
              <div>
                <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                  Quick Pick from Recipes
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {recipes.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handlePickRecipe(r)}
                      className={`px-2.5 py-1 rounded-full text-[12px] font-medium border cursor-pointer ${
                        recipeId === r.id ? 'ring-2 ring-sky-500/60' : ''
                      }`}
                      style={{
                        backgroundColor: 'var(--control-bg)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--ink-primary)'
                      }}
                    >
                      {r.emoji} {r.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Meal Name
              </label>
              <input
                type="text"
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Street Tacos, Margherita Pizza..."
                className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1.5 th-ink-secondary">
                Icon
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MEAL_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-8 h-8 rounded-lg text-[16px] cursor-pointer ${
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
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Defrost chicken in morning..."
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {editingSlot.existing ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSlot(null)}
                  className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--fab-blue)' }}
                >
                  Save Meal
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
