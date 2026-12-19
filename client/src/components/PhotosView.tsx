import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  FolderPlus,
  MonitorPlay,
  Pencil,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  X
} from 'lucide-react';
import type { PhotoAlbum, PhotoItem } from '../types';
import { api } from '../api';
import { selectScreensaverPhotos } from '../utils/displayProfile';

interface PhotosViewProps {
  /** Starts the screensaver; with a source, previews that source once. */
  onStartScreensaver: (source?: string) => void;
  onPhotosChanged: () => void;
  /** What this display's screensaver currently shows (resolved). */
  displaySource: string;
  displayName: string;
  onSetDisplaySource: (source: string) => void;
}

type Filter = 'all' | 'art' | 'photos' | 'selected' | `album:${number}`;

export const PhotosView: React.FC<PhotosViewProps> = ({
  onStartScreensaver,
  onPhotosChanged,
  displaySource,
  displayName,
  onSetDisplaySource
}) => {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [uploading, setUploading] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [toast, setToast] = useState('');

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2600);
  };

  const load = async () => {
    const [p, a] = await Promise.all([api.getPhotos(), api.getAlbums()]);
    setPhotos(p);
    setAlbums(a);
  };

  useEffect(() => {
    load();
  }, []);

  const currentAlbum = useMemo(() => {
    const m = /^album:(\d+)$/.exec(filter);
    return m ? albums.find((a) => a.id === Number(m[1])) || null : null;
  }, [filter, albums]);

  // If the album being viewed was deleted, fall back to All.
  useEffect(() => {
    if (filter.startsWith('album:') && !currentAlbum) setFilter('all');
  }, [currentAlbum, filter]);

  const visible = useMemo(() => {
    if (filter === 'all') return photos;
    if (filter === 'art') return photos.filter((p) => p.category === 'art');
    if (filter === 'photos') return photos.filter((p) => p.category !== 'art');
    if (filter === 'selected') return photos.filter((p) => p.in_screensaver);
    const id = Number(filter.split(':')[1]);
    return photos.filter((p) => (p.album_ids || []).includes(id));
  }, [photos, filter]);

  const refreshAll = async () => {
    await load();
    onPhotosChanged();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await api.uploadPhotos(files, 'photo', currentAlbum ? currentAlbum.id : undefined);
      await refreshAll();
      flash(
        currentAlbum
          ? `Added ${files.length} photo${files.length === 1 ? '' : 's'} to ${currentAlbum.name}`
          : `Uploaded ${files.length} photo${files.length === 1 ? '' : 's'}`
      );
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const toggleSelect = (id: number) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const exitSelect = () => {
    setSelecting(false);
    setSelected([]);
    setAddMenuOpen(false);
  };

  const handleCreateAlbum = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const name = newAlbumName.trim();
    if (!name) return;
    const album = await api.createAlbum(name, selecting ? selected : []);
    setNewAlbumName('');
    setNewAlbumOpen(false);
    if (selecting) {
      flash(`Created ${album.name} with ${selected.length} photo${selected.length === 1 ? '' : 's'}`);
      exitSelect();
    }
    await refreshAll();
    setFilter(`album:${album.id}`);
  };

  const addSelectedTo = async (album: PhotoAlbum) => {
    await api.setAlbumPhotos(album.id, selected, 'add');
    flash(`Added ${selected.length} to ${album.name}`);
    exitSelect();
    await refreshAll();
  };

  const removeSelectedFromAlbum = async () => {
    if (!currentAlbum) return;
    await api.setAlbumPhotos(currentAlbum.id, selected, 'remove');
    flash(`Removed ${selected.length} from ${currentAlbum.name}`);
    exitSelect();
    await refreshAll();
  };

  const deleteSelected = async () => {
    const deletable = photos.filter((p) => selected.includes(p.id) && p.category !== 'art');
    if (deletable.length === 0) return;
    if (!window.confirm(`Delete ${deletable.length} uploaded photo${deletable.length === 1 ? '' : 's'} permanently?`)) return;
    for (const p of deletable) await api.deletePhoto(p.id);
    exitSelect();
    await refreshAll();
  };

  const handleRename = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!currentAlbum || renaming === null) return;
    if (renaming.trim()) await api.renameAlbum(currentAlbum.id, renaming.trim());
    setRenaming(null);
    await load();
  };

  const handleDeleteAlbum = async () => {
    if (!currentAlbum) return;
    if (!window.confirm(`Delete the album "${currentAlbum.name}"? The photos stay in your library.`)) return;
    await api.deleteAlbum(currentAlbum.id);
    setFilter('all');
    await refreshAll();
  };

  const handleToggleScreensaver = async (photo: PhotoItem) => {
    await api.updatePhoto(photo.id, { in_screensaver: !photo.in_screensaver });
    await refreshAll();
  };

  const handleDelete = async (photo: PhotoItem) => {
    await api.deletePhoto(photo.id);
    await refreshAll();
  };

  // The source a "Show on this display" button would set for the current view.
  const viewSource =
    filter === 'all' ? 'all' : filter === 'art' ? 'art' : filter === 'photos' ? 'photos' : filter;
  const viewIsDisplaySource = displaySource === viewSource;
  const displayShowing = selectScreensaverPhotos(photos, displaySource).length;

  const chip = (id: Filter, label: string, count: number) => (
    <button
      key={id}
      onClick={() => {
        setFilter(id);
        setRenaming(null);
      }}
      className={`px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
        filter === id ? 'text-white' : 'th-control'
      }`}
      style={filter === id ? { backgroundColor: 'var(--fab-blue)' } : undefined}
    >
      {label} <span className="opacity-70 font-medium">{count}</span>
      {displaySource === (id === 'selected' ? 'selected' : id) && (
        <Tv className="inline w-3.5 h-3.5 ml-1 -mt-0.5" />
      )}
    </button>
  );

  return (
    <div
      className="flex-1 overflow-y-auto p-5 transition-colors duration-300"
      style={{ backgroundColor: 'var(--canvas-bg)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-editorial text-[26px] th-ink">Photos &amp; Albums</h2>
          <p className="text-[13px] th-ink-secondary">
            <span className="font-semibold">{displayName}</span> screensaver shows{' '}
            {describeSource(displaySource, albums)} ({displayShowing} pictures).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onStartScreensaver()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors th-control"
          >
            <MonitorPlay className="w-4 h-4" />
            Launch Screensaver
          </button>
          <button
            onClick={() => (selecting ? exitSelect() : setSelecting(true))}
            className="px-4 py-2 rounded-full text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors th-control"
          >
            <CheckSquare className="w-4 h-4" />
            {selecting ? 'Done' : 'Select'}
          </button>
          <label
            className="px-4 py-2 rounded-full text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer hover:opacity-95 transition-opacity"
            style={{ backgroundColor: 'var(--fab-blue)' }}
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'Uploading...' : currentAlbum ? `Upload to ${currentAlbum.name}` : 'Upload Photos'}
            <input type="file" accept="image/*" multiple onChange={handleUpload} className="hidden" />
          </label>
        </div>
      </div>

      {/* Album / collection chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-3">
        {chip('all', 'All', photos.length)}
        {chip('art', 'Art', photos.filter((p) => p.category === 'art').length)}
        {chip('photos', 'Uploads', photos.filter((p) => p.category !== 'art').length)}
        {chip('selected', 'Hand-picked', photos.filter((p) => p.in_screensaver).length)}
        {albums.map((a) => chip(`album:${a.id}`, a.name, a.photo_count))}
        {newAlbumOpen ? (
          <form onSubmit={handleCreateAlbum} className="flex items-center gap-1.5">
            <input
              autoFocus
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder="Album name"
              className="px-3 py-1.5 rounded-full text-[13px] th-input w-40"
            />
            <button type="submit" className="p-1.5 rounded-full th-control cursor-pointer" aria-label="Create album">
              <Check className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setNewAlbumOpen(false)}
              className="p-1.5 rounded-full th-control cursor-pointer"
              aria-label="Cancel"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <button
            onClick={() => setNewAlbumOpen(true)}
            className="px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer th-control flex items-center gap-1.5"
          >
            <FolderPlus className="w-4 h-4" /> New album
          </button>
        )}
      </div>

      {/* Current view header: show-on-display, rename/delete album */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 mb-4 px-4 py-3 rounded-2xl border"
        style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border-color)' }}
      >
        <div className="min-w-0">
          {currentAlbum && renaming !== null ? (
            <form onSubmit={handleRename} className="flex items-center gap-1.5">
              <input
                autoFocus
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                className="px-3 py-1.5 rounded-xl text-[14px] th-input"
              />
              <button type="submit" className="p-1.5 rounded-full th-control cursor-pointer" aria-label="Save name">
                <Check className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <div className="text-[15px] font-semibold th-ink">
              {currentAlbum ? currentAlbum.name : viewLabel(filter)}{' '}
              <span className="th-ink-muted font-normal">· {visible.length}</span>
            </div>
          )}
          {filter === 'selected' && (
            <div className="text-[12px] th-ink-muted">Pictures ticked “In Screensaver” on any view.</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentAlbum && renaming === null && (
            <>
              <button
                onClick={() => setRenaming(currentAlbum.name)}
                className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" /> Rename
              </button>
              <button
                onClick={handleDeleteAlbum}
                className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer flex items-center gap-1.5 hover:text-rose-500"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete album
              </button>
            </>
          )}
          <button
            onClick={() => onStartScreensaver(viewSource)}
            disabled={visible.length === 0}
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer flex items-center gap-1.5 disabled:opacity-40"
          >
            <MonitorPlay className="w-3.5 h-3.5" /> Preview
          </button>
          <button
            onClick={() => {
              onSetDisplaySource(viewSource);
              flash(`${displayName} screensaver now shows ${describeSource(viewSource, albums)}`);
            }}
            disabled={viewIsDisplaySource || visible.length === 0}
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer flex items-center gap-1.5 text-white disabled:opacity-50"
            style={{ backgroundColor: viewIsDisplaySource ? '#10b981' : 'var(--fab-blue)' }}
          >
            {viewIsDisplaySource ? <Check className="w-3.5 h-3.5" /> : <Tv className="w-3.5 h-3.5" />}
            {viewIsDisplaySource ? `Showing on ${displayName}` : `Use on ${displayName}`}
          </button>
        </div>
      </div>

      {/* Selection action bar */}
      {selecting && (
        <div
          className="sticky top-0 z-10 flex flex-wrap items-center gap-2 mb-4 px-4 py-2.5 rounded-2xl border shadow-sm"
          style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
        >
          <span className="text-[13px] font-semibold th-ink mr-2">{selected.length} selected</span>
          <button
            onClick={() => setSelected(visible.map((p) => p.id))}
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer"
          >
            Select all
          </button>
          <div className="relative">
            <button
              onClick={() => setAddMenuOpen((v) => !v)}
              disabled={selected.length === 0}
              className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--fab-blue)' }}
            >
              Add to album…
            </button>
            {addMenuOpen && selected.length > 0 && (
              <div
                className="absolute left-0 top-full mt-1.5 w-56 rounded-xl border shadow-lg py-1 z-20"
                style={{ backgroundColor: 'var(--surface-bg)', borderColor: 'var(--border-color)' }}
              >
                {albums.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => addSelectedTo(a)}
                    className="w-full text-left px-3.5 py-2 text-[13px] th-ink hover:bg-black/5 cursor-pointer"
                  >
                    {a.name} <span className="th-ink-muted">({a.photo_count})</span>
                  </button>
                ))}
                <button
                  onClick={() => {
                    setAddMenuOpen(false);
                    setNewAlbumOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[13px] font-semibold hover:bg-black/5 cursor-pointer flex items-center gap-1.5"
                  style={{ color: 'var(--fab-blue)' }}
                >
                  <FolderPlus className="w-4 h-4" /> New album with these
                </button>
              </div>
            )}
          </div>
          {currentAlbum && (
            <button
              onClick={removeSelectedFromAlbum}
              disabled={selected.length === 0}
              className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer disabled:opacity-40"
            >
              Remove from {currentAlbum.name}
            </button>
          )}
          <button
            onClick={deleteSelected}
            disabled={!photos.some((p) => selected.includes(p.id) && p.category !== 'art')}
            className="px-3 py-1.5 rounded-full text-[12.5px] font-semibold th-control cursor-pointer disabled:opacity-40 hover:text-rose-500"
          >
            Delete uploads
          </button>
        </div>
      )}

      {visible.length === 0 && (
        <div className="text-center py-16 th-ink-muted text-[14px]">
          {currentAlbum
            ? 'This album is empty. Upload straight into it, or use Select on another view to add pictures.'
            : 'Nothing here yet.'}
        </div>
      )}

      {/* Gallery Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {visible.map((photo) => {
          const isSel = selected.includes(photo.id);
          const albumNames = albums
            .filter((a) => (photo.album_ids || []).includes(a.id))
            .map((a) => a.name);
          return (
            <div
              key={photo.id}
              data-photo-id={photo.id}
              onClick={selecting ? () => toggleSelect(photo.id) : undefined}
              className={`group rounded-2xl overflow-hidden border shadow-[0_2px_8px_rgba(15,23,42,0.06)] flex flex-col ${
                selecting ? 'cursor-pointer' : ''
              }`}
              style={{
                backgroundColor: 'var(--surface-bg)',
                borderColor: isSel ? 'var(--fab-blue)' : 'var(--border-color)',
                boxShadow: isSel ? '0 0 0 3px var(--fab-blue)' : undefined
              }}
            >
              <div className="relative aspect-video bg-neutral-900 overflow-hidden">
                <img
                  src={photo.url}
                  alt={photo.title}
                  loading="lazy"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
                {photo.category === 'art' && (
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-sm text-white text-[11px] font-medium flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-300" /> Art
                  </span>
                )}
                {selecting ? (
                  <span
                    className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full border-2 flex items-center justify-center ${
                      isSel ? 'bg-sky-600 border-sky-600 text-white' : 'bg-white/70 border-white'
                    }`}
                  >
                    {isSel && <Check className="w-4 h-4 stroke-[3]" />}
                  </span>
                ) : (
                  <button
                    onClick={() => handleToggleScreensaver(photo)}
                    title="Include in the Hand-picked collection"
                    className={`absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 backdrop-blur-sm transition-colors cursor-pointer ${
                      photo.in_screensaver
                        ? 'bg-emerald-600/90 text-white'
                        : 'bg-white/85 text-slate-800 hover:bg-white'
                    }`}
                  >
                    {photo.in_screensaver && <Check className="w-3 h-3 stroke-[3]" />}
                    {photo.in_screensaver ? 'Hand-picked' : 'Pick'}
                  </button>
                )}
              </div>

              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium truncate th-ink">{photo.title || photo.filename}</div>
                  {albumNames.length > 0 && (
                    <div className="text-[11px] th-ink-muted truncate">{albumNames.join(' · ')}</div>
                  )}
                </div>
                {!selecting && photo.category !== 'art' && (
                  <button
                    onClick={() => handleDelete(photo)}
                    title="Delete photo"
                    className="p-1.5 rounded-lg hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer th-ink-muted shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 text-white text-[13px] font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};

function viewLabel(filter: Filter): string {
  if (filter === 'all') return 'Everything';
  if (filter === 'art') return 'Art collection';
  if (filter === 'photos') return 'Uploaded photos';
  if (filter === 'selected') return 'Hand-picked';
  return 'Album';
}

export function describeSource(source: string, albums: PhotoAlbum[]): string {
  const m = /^album:(\d+)$/.exec(source);
  if (m) {
    const a = albums.find((x) => x.id === Number(m[1]));
    return a ? `the “${a.name}” album` : 'a deleted album';
  }
  if (source === 'art') return 'the art collection';
  if (source === 'photos') return 'uploaded photos';
  if (source === 'all') return 'everything';
  return 'hand-picked pictures';
}
