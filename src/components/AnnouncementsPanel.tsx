import { useMemo, useState, type FormEvent } from 'react';
import {
  Megaphone,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Announcement,
  AnnouncementTargetScope,
  LMSState,
  UserAccount,
} from '../types/lms';
import {
  ROLE_LABELS,
  canUserDeleteAnnouncement,
  createId,
  formatClassOptionLabel,
  formatDateTimeId,
  getAnnouncementTargetLabel,
  getTeacherAllowedAnnouncementScopes,
  getVisibleAnnouncementsForUser,
} from '../utils/lmsLogic';

interface AnnouncementsPanelProps {
  currentUser: UserAccount;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

export function AnnouncementsPanel({
  currentUser,
  state,
  onUpdateState,
  onNotify,
}: AnnouncementsPanelProps) {
  const canCompose = currentUser.role === 'super_admin' || currentUser.role === 'guru';
  const isAdmin = currentUser.role === 'super_admin';

  const teacherScopes = useMemo(() => {
    if (currentUser.role !== 'guru') {
      return { classIds: [] as string[], gradeLevels: [] as string[] };
    }
    return getTeacherAllowedAnnouncementScopes(state, currentUser.id);
  }, [state, currentUser]);

  const availableClasses = useMemo(() => {
    if (isAdmin) {
      return state.classes.filter((c) => !c.isGraduated);
    }
    const allowedSet = new Set(teacherScopes.classIds);
    return state.classes.filter((c) => allowedSet.has(c.id));
  }, [isAdmin, state.classes, teacherScopes.classIds]);

  const availableGrades = useMemo(() => {
    if (isAdmin) {
      const fromClasses = new Set(
        state.classes.filter((c) => !c.isGraduated).map((c) => c.gradeLevel)
      );
      fromClasses.add('7');
      fromClasses.add('8');
      fromClasses.add('9');
      return Array.from(fromClasses).sort((a, b) => Number(a) - Number(b));
    }
    return teacherScopes.gradeLevels;
  }, [isAdmin, state.classes, teacherScopes.gradeLevels]);

  const visibleAnnouncements = useMemo(
    () => getVisibleAnnouncementsForUser(state, currentUser),
    [state, currentUser]
  );

  const [showForm, setShowForm] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'pinned'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [targetScope, setTargetScope] = useState<AnnouncementTargetScope>(
    isAdmin ? 'all' : availableClasses.length > 0 ? 'class' : 'grade'
  );
  const [targetGradeLevel, setTargetGradeLevel] = useState<string>(availableGrades[0] ?? '8');
  const [targetClassId, setTargetClassId] = useState<string>(availableClasses[0]?.id ?? '');
  const [isPinned, setIsPinned] = useState(false);
  const [formError, setFormError] = useState('');

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleAnnouncements.filter((ann) => {
      if (filterMode === 'pinned' && !ann.isPinned) return false;
      if (!q) return true;
      const targetLabel = getAnnouncementTargetLabel(ann, state.classes).toLowerCase();
      return (
        ann.title.toLowerCase().includes(q) ||
        ann.content.toLowerCase().includes(q) ||
        ann.authorName.toLowerCase().includes(q) ||
        targetLabel.includes(q)
      );
    });
  }, [visibleAnnouncements, filterMode, searchQuery, state.classes]);

  const pinnedCount = visibleAnnouncements.filter((a) => a.isPinned).length;

  const handleResetForm = () => {
    setTitle('');
    setContent('');
    setTargetScope(isAdmin ? 'all' : availableClasses.length > 0 ? 'class' : 'grade');
    setTargetGradeLevel(availableGrades[0] ?? '8');
    setTargetClassId(availableClasses[0]?.id ?? '');
    setIsPinned(false);
    setFormError('');
  };

  const handleCreateAnnouncement = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) {
      setFormError('Judul dan isi pengumuman wajib diisi.');
      return;
    }
    if (targetScope === 'grade' && !targetGradeLevel) {
      setFormError('Pilih tingkat kelas tujuan.');
      return;
    }
    if (targetScope === 'class' && !targetClassId) {
      setFormError('Pilih kelas tujuan.');
      return;
    }

    const newAnnouncement: Announcement = {
      id: createId('ann'),
      title: cleanTitle,
      content: cleanContent,
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorRole: currentUser.role,
      targetScope,
      targetGradeLevel: targetScope === 'grade' ? targetGradeLevel : undefined,
      targetClassId: targetScope === 'class' ? targetClassId : undefined,
      isPinned: isAdmin ? isPinned : false,
      createdAt: new Date().toISOString(),
    };

    onUpdateState((prev) => ({
      ...prev,
      announcements: [newAnnouncement, ...(prev.announcements ?? [])],
    }));

    const targetLabel = getAnnouncementTargetLabel(newAnnouncement, state.classes);
    onNotify(`Pengumuman untuk ${targetLabel} berhasil dipublikasikan.`);
    handleResetForm();
    setShowForm(false);
  };

  const handleTogglePin = (announcement: Announcement) => {
    if (!isAdmin) return;
    onUpdateState((prev) => ({
      ...prev,
      announcements: (prev.announcements ?? []).map((ann) =>
        ann.id === announcement.id ? { ...ann, isPinned: !ann.isPinned } : ann
      ),
    }));
    onNotify(
      announcement.isPinned
        ? 'Semat pengumuman dilepas.'
        : 'Pengumuman disematkan di urutan teratas.',
      'info'
    );
  };

  const handleDelete = (announcement: Announcement) => {
    onUpdateState((prev) => ({
      ...prev,
      announcements: (prev.announcements ?? []).filter((ann) => ann.id !== announcement.id),
    }));
    onNotify(`Pengumuman "${announcement.title}" dihapus.`);
  };

  const roleScopeHint =
    currentUser.role === 'guru'
      ? 'Menampilkan pengumuman sekolah, tingkat, dan kelas yang Anda ampu.'
      : currentUser.role === 'siswa'
        ? 'Menampilkan pengumuman sekolah, tingkat, dan kelas Anda saat ini.'
        : currentUser.role === 'orang_tua'
          ? 'Menampilkan pengumuman sekolah dan kelas anak yang tertaut.'
          : 'Kelola pengumuman resmi untuk seluruh sekolah, per tingkat (7–9), atau per kelas.';

  const teacherCanPost =
    isAdmin || availableClasses.length > 0 || availableGrades.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Pengumuman
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {roleScopeHint}
          </p>
        </div>

        {canCompose && teacherCanPost && (
          <button
            type="button"
            onClick={() => {
              if (!showForm) {
                setTargetScope(isAdmin ? 'all' : availableClasses.length > 0 ? 'class' : 'grade');
                if (!targetClassId && availableClasses[0]) setTargetClassId(availableClasses[0].id);
                if (!targetGradeLevel && availableGrades[0]) setTargetGradeLevel(availableGrades[0]);
              }
              setShowForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {showForm ? (
              <>
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Tutup Form</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Buat Pengumuman</span>
              </>
            )}
          </button>
        )}
      </div>

      {canCompose && showForm && (
        <form
          onSubmit={handleCreateAnnouncement}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-3xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Tulis Pengumuman Baru
            </h2>
            <span className="text-xs text-slate-500">
              TA {state.config.academicYear} · Semester {state.config.activeSemester}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="ann-title" className="block text-xs font-medium text-slate-700 mb-1">
                Judul Pengumuman
              </label>
              <input
                id="ann-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="cth: Jadwal Ulangan Harian Kelas VIII-A"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>

            <div>
              <label htmlFor="ann-scope" className="block text-xs font-medium text-slate-700 mb-1">
                Sasaran Penerima
              </label>
              <select
                id="ann-scope"
                value={targetScope}
                onChange={(e) => {
                  setTargetScope(e.target.value as AnnouncementTargetScope);
                  if (formError) setFormError('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                {isAdmin && <option value="all">Semua Sekolah</option>}
                {availableGrades.length > 0 && <option value="grade">Per Tingkat Kelas</option>}
                {availableClasses.length > 0 && <option value="class">Kelas Tertentu</option>}
              </select>
            </div>

            {targetScope === 'grade' && (
              <div>
                <label htmlFor="ann-grade" className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Tingkat
                </label>
                <select
                  id="ann-grade"
                  value={targetGradeLevel}
                  onChange={(e) => setTargetGradeLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  {availableGrades.map((g) => (
                    <option key={g} value={g}>
                      Tingkat {g} (Kelas {g === '7' ? 'VII' : g === '8' ? 'VIII' : 'IX'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {targetScope === 'class' && (
              <div>
                <label htmlFor="ann-class" className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Kelas
                </label>
                <select
                  id="ann-class"
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  {availableClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {formatClassOptionLabel(cls)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="ann-content" className="block text-xs font-medium text-slate-700 mb-1">
                Isi Pengumuman
              </label>
              <textarea
                id="ann-content"
                rows={4}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="Tuliskan arahan kelas, jadwal masuk, atau pengingat tugas secara jelas..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
              />
            </div>
          </div>

          {isAdmin && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-teal-700"
              />
              <span>Sematkan di urutan teratas papan pengumuman</span>
            </label>
          )}

          {formError && (
            <p role="alert" className="text-xs text-red-700">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                handleResetForm();
                setShowForm(false);
              }}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
            >
              Publikasikan Pengumuman
            </button>
          </div>
        </form>
      )}

      {/* Filter & pencarian */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filterMode === 'all'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Semua ({visibleAnnouncements.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('pinned')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filterMode === 'pinned'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Disematkan ({pinnedCount})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul, isi, atau kelas..."
            aria-label="Cari pengumuman"
            className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Bersihkan pencarian pengumuman"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Daftar pengumuman */}
      {filteredAnnouncements.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Megaphone className="mx-auto h-7 w-7 text-slate-300" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-700">
            {visibleAnnouncements.length === 0
              ? 'Belum ada pengumuman untuk Anda saat ini.'
              : 'Tidak ada pengumuman yang cocok dengan pencarian.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAnnouncements.map((ann) => {
            const targetLabel = getAnnouncementTargetLabel(ann, state.classes);
            const canDelete = canUserDeleteAnnouncement(currentUser, ann);
            const scopeClassName =
              ann.targetScope === 'all'
                ? 'bg-blue-50 text-blue-800 border-blue-200'
                : ann.targetScope === 'grade'
                  ? 'bg-teal-50 text-teal-800 border-teal-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200';
            return (
              <article
                key={ann.id}
                className={`bg-white rounded-xl border p-5 space-y-2.5 ${
                  ann.isPinned ? 'border-blue-300 bg-blue-50/20' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${scopeClassName}`}
                      >
                        {targetLabel}
                      </span>
                      {ann.isPinned && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          Disematkan
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {ann.title}
                    </h2>
                  </div>

                  {(isAdmin || canDelete) && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleTogglePin(ann)}
                          aria-label={
                            ann.isPinned
                              ? `Lepas semat ${ann.title}`
                              : `Sematkan ${ann.title}`
                          }
                          title={ann.isPinned ? 'Lepas semat' : 'Sematkan'}
                          className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                            ann.isPinned
                              ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                          }`}
                        >
                          <Pin className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(ann)}
                          aria-label={`Hapus pengumuman ${ann.title}`}
                          title="Hapus pengumuman"
                          className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                  {ann.content}
                </p>

                <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">{ann.authorName}</span>
                  <span>({ROLE_LABELS[ann.authorRole]})</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatDateTimeId(ann.createdAt)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
