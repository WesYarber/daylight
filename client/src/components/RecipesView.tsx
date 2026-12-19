import React, { useEffect, useState } from 'react';
import { Clock, Plus, ShoppingCart, Trash2, Users, X, Check } from 'lucide-react';
import type { Recipe } from '../types';
import { api } from '../api';

const CATEGORIES = ['All', 'Breakfast', 'Lunch', 'Dinner', 'Dessert', 'Snack'];

export const RecipesView: React.FC = () => {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [filterCat, setFilterCat] = useState('All');
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editModal, setEditModal] = useState(false);
  const [toast, setToast] = useState('');

  const [editId, setEditId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('🍽️');
  const [category, setCategory] = useState('Dinner');
  const [prepTime, setPrepTime] = useState('30 min');
  const [servings, setServings] = useState(4);
  const [ingredientsText, setIngredientsText] = useState('');
  const [instructions, setInstructions] = useState('');

  const loadRecipes = async () => {
    const data = await api.getRecipes();
    setRecipes(data);
  };

  useEffect(() => {
    loadRecipes();
  }, []);

  const openNew = () => {
    setEditId(null);
    setTitle('');
    setEmoji('🍽️');
    setCategory('Dinner');
    setPrepTime('30 min');
    setServings(4);
    setIngredientsText('');
    setInstructions('');
    setEditModal(true);
  };

  const openEdit = (r: Recipe) => {
    setEditId(r.id);
    setTitle(r.title);
    setEmoji(r.emoji);
    setCategory(r.category);
    setPrepTime(r.prep_time);
    setServings(r.servings);
    setIngredientsText(r.ingredients.join('\n'));
    setInstructions(r.instructions);
    setSelectedRecipe(null);
    setEditModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const payload = {
      title: title.trim(),
      emoji,
      category,
      prep_time: prepTime,
      servings,
      ingredients: ingredientsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      instructions
    };
    if (editId) {
      await api.updateRecipe(editId, payload);
    } else {
      await api.createRecipe(payload);
    }
    setEditModal(false);
    await loadRecipes();
  };

  const handleDelete = async (id: number) => {
    await api.deleteRecipe(id);
    setSelectedRecipe(null);
    await loadRecipes();
  };

  const handleSendToGroceries = async (id: number) => {
    const res = await api.recipeToGrocery(id);
    setToast(`Added ${res.added} ingredients to ${res.list_title}`);
    setTimeout(() => setToast(''), 3000);
  };

  const filtered =
    filterCat === 'All' ? recipes : recipes.filter((r) => r.category === filterCat);

  return (
    <div
      className="flex-1 overflow-y-auto p-5 pb-20 relative transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      {toast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-[13px] font-semibold animate-fadeIn">
          <Check className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-editorial text-[26px] th-ink">Family Recipe Box</h2>
          <p className="text-[13px] th-ink-secondary">
            Save favorites and send ingredients straight to your Grocery List with one tap.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setFilterCat(cat)}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer"
              style={
                filterCat === cat
                  ? { backgroundColor: 'var(--fab-blue)', color: '#ffffff' }
                  : { backgroundColor: 'var(--control-bg)', color: 'var(--ink-secondary)' }
              }
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((recipe) => (
          <div
            key={recipe.id}
            onClick={() => setSelectedRecipe(recipe)}
            className="rounded-2xl border hover:shadow-md transition-all p-5 flex flex-col justify-between cursor-pointer"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/20 flex items-center justify-center text-[26px]">
                  {recipe.emoji}
                </div>
                <span
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--control-bg)', color: 'var(--ink-secondary)' }}
                >
                  {recipe.category}
                </span>
              </div>
              <h3 className="font-editorial text-[21px] leading-snug th-ink">{recipe.title}</h3>
              <div className="flex items-center gap-3 text-[12px] mt-1.5 th-ink-muted">
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {recipe.prep_time}
                </span>
                <span className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {recipe.servings} servings
                </span>
              </div>
              <p className="text-[12.5px] mt-3 line-clamp-2 th-ink-secondary">
                {recipe.ingredients.slice(0, 4).join(' • ')}
                {recipe.ingredients.length > 4 ? ` +${recipe.ingredients.length - 4} more` : ''}
              </p>
            </div>

            <div
              className="mt-4 pt-3 border-t flex items-center justify-between"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <span className="text-[12px] font-semibold" style={{ color: 'var(--fab-blue)' }}>
                View recipe →
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSendToGroceries(recipe.id);
                }}
                className="px-3 py-1.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Add to Groceries
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Floating Add Recipe FAB */}
      <button
        onClick={openNew}
        title="Add Recipe"
        className="fixed bottom-6 right-6 w-13 h-13 rounded-full text-white shadow-lg hover:scale-105 active:scale-95 transition-transform flex items-center justify-center z-30 cursor-pointer"
        style={{ backgroundColor: 'var(--fab-blue)' }}
      >
        <Plus className="w-6 h-6 stroke-[2.4]" />
      </button>

      {/* Recipe Detail Modal */}
      {selectedRecipe && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setSelectedRecipe(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-[36px]">{selectedRecipe.emoji}</span>
                <div>
                  <h2 className="font-editorial text-[26px] leading-tight th-ink">
                    {selectedRecipe.title}
                  </h2>
                  <div className="text-[12.5px] mt-0.5 th-ink-muted">
                    {selectedRecipe.category} • {selectedRecipe.prep_time} • Serves{' '}
                    {selectedRecipe.servings}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedRecipe(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[13px] font-bold uppercase tracking-wider th-ink-muted">
                  Ingredients
                </h3>
                <button
                  onClick={() => handleSendToGroceries(selectedRecipe.id)}
                  className="px-3 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Send all to Grocery List
                </button>
              </div>
              <ul
                className="space-y-1.5 rounded-2xl p-3.5"
                style={{ backgroundColor: 'var(--surface-subtle)' }}
              >
                {selectedRecipe.ingredients.map((ing, i) => (
                  <li key={i} className="text-[13.5px] flex items-center gap-2 th-ink">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                    {ing}
                  </li>
                ))}
              </ul>
            </div>

            {selectedRecipe.instructions && (
              <div>
                <h3 className="text-[13px] font-bold uppercase tracking-wider mb-1.5 th-ink-muted">
                  Instructions
                </h3>
                <p className="text-[14px] leading-relaxed whitespace-pre-line th-ink-secondary">
                  {selectedRecipe.instructions}
                </p>
              </div>
            )}

            <div
              className="flex items-center justify-between pt-3 border-t"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <button
                onClick={() => handleDelete(selectedRecipe.id)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-[13px] font-semibold cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
              <button
                onClick={() => openEdit(selectedRecipe)}
                className="px-4 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Edit Recipe
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Recipe Modal */}
      {editModal && (
        <div
          className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={() => setEditModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
            className="rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 animate-fadeIn border"
            style={{
              backgroundColor: 'var(--surface-bg)',
              borderColor: 'var(--border-color)'
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-[24px] th-ink">
                {editId ? 'Edit Recipe' : 'New Recipe'}
              </h2>
              <button
                type="button"
                onClick={() => setEditModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer th-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-[72px_1fr] gap-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Icon
                </label>
                <input
                  type="text"
                  value={emoji}
                  onChange={(e) => setEmoji(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-center text-[18px] th-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Recipe Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Honey Garlic Salmon"
                  className="w-full px-3.5 py-2.5 rounded-xl text-[14px] th-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[13px] th-input"
                >
                  {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Prep Time
                </label>
                <input
                  type="text"
                  value={prepTime}
                  onChange={(e) => setPrepTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-[13px] th-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                  Servings
                </label>
                <input
                  type="number"
                  min={1}
                  value={servings}
                  onChange={(e) => setServings(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl text-[13px] th-input"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Ingredients (one per line)
              </label>
              <textarea
                rows={4}
                value={ingredientsText}
                onChange={(e) => setIngredientsText(e.target.value)}
                placeholder={`1 lb pasta\n2 cups marinara sauce\nFresh basil`}
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1 th-ink-secondary">
                Instructions
              </label>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Cook pasta al dente, simmer sauce..."
                className="w-full px-3.5 py-2 rounded-xl text-[13.5px] th-input"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModal(false)}
                className="px-4 py-2 rounded-xl text-[13px] font-semibold cursor-pointer th-control"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-white text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--fab-blue)' }}
              >
                Save Recipe
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
