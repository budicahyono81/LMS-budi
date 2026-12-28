import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CalendarEvent,
  CalendarEventCategory,
  LMSState,
  UserAccount,
} from '../types/lms';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_CUSTOM_COLOR_OPTIONS,
  MONTH_NAMES_ID,
  WEEKDAY_HEADERS_ID,
  buildMonthGridCells,
  createId,
  formatDateId,
  formatEventDateRangeId,
  getDerivedMeetingCalendarItems,
  getHolidayWarningForDate,
  getTodayDateStr,
  getVisibleCalendarEventsForUser,
  getWeekdayNameId,
  isDateInEventRange,
  isWeekendDate,
  mergeNationalHolidayEvents,
  moveCalendarEventToDate,
  type DerivedCalendarItem,
} from '../utils/lmsLogic';
import { buildNationalHolidayEvents } from '../data/indonesiaHolidays';

interface EducationCalendarPanelProps {
  currentUser: UserAccount;
  state: LMSState;
  onUpdateState: (updater: (prev: LMSState) => LMSState) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const COLOR_CLASS_BY_HEX: Record<string, { chip: string; swatch: string; dot: string }> = {
  '#DC2626': {
    chip: 'bg-red-100 text-red-900 border-red-200',
    swatch: 'bg-red-600',
    dot: 'bg-red-600',
  },
  '#E11D48': {
    chip: 'bg-rose-100 text-rose-900 border-rose-200',
    swatch: 'bg-rose-600',
    dot: 'bg-rose-600',
  },
  '#D97706': {
    chip: 'bg-amber-100 text-amber-900 border-amber-200',
    swatch: 'bg-amber-600',
    dot: 'bg-amber-600',
  },
  '#0F766E': {
    chip: 'bg-teal-100 text-teal-900 border-teal-200',
    swatch: 'bg-teal-700',
    dot: 'bg-teal-700',
  },
  '#1D4ED8': {
    chip: 'bg-blue-100 text-blue-900 border-blue-200',
    swatch: 'bg-blue-700',
    dot: 'bg-blue-700',
  },
  '#7C3AED': {
    chip: 'bg-violet-100 text-violet-900 border-violet-200',
    swatch: 'bg-violet-600',
    dot: 'bg-violet-600',
  },
  '#059669': {
    chip: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    swatch: 'bg-emerald-600',
    dot: 'bg-emerald-600',
  },
  '#475569': {
    chip: 'bg-slate-200 text-slate-900 border-slate-300',
    swatch: 'bg-slate-600',
    dot: 'bg-slate-600',
  },
};

function getEventColorClasses(event: CalendarEvent): { chip: string; dot: string } {
  if (event.colorHex && COLOR_CLASS_BY_HEX[event.colorHex]) {
    return {
      chip: COLOR_CLASS_BY_HEX[event.colorHex].chip,
      dot: COLOR_CLASS_BY_HEX[event.colorHex].dot,
    };
  }
  const meta = CALENDAR_CATEGORY_META[event.category];
  return { chip: meta.chipClass, dot: meta.dotClass };
}

const CATEGORY_ORDER: CalendarEventCategory[] = [
  'national_holiday',
  'holiday',
  'exam',
  'school_event',
  'academic',
];

export function EducationCalendarPanel({
  currentUser,
  state,
  onUpdateState,
  onNotify,
}: EducationCalendarPanelProps) {
  const isAdmin = currentUser.role === 'super_admin';
  const todayStr = useMemo(() => getTodayDateStr(), []);
  const initialDate = useMemo(() => {
    const [y, m] = todayStr.split('-').map(Number);
    return { year: y, monthIndex: m - 1 };
  }, [todayStr]);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonthIndex, setViewMonthIndex] = useState(initialDate.monthIndex);
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [selectedDateStr, setSelectedDateStr] = useState(todayStr);
  const [showMeetings, setShowMeetings] = useState(true);
  const [draggedEventId, setDraggedEventId] = useState<string | null>(null);
  const [dragOverDateStr, setDragOverDateStr] = useState<string | null>(null);

  // Form modal / panel state for creating & editing school events
  const [showEventForm, setShowEventForm] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDesc, setEventDesc] = useState('');
  const [eventStartDate, setEventStartDate] = useState(todayStr);
  const [eventEndDate, setEventEndDate] = useState(todayStr);
  const [eventCategory, setEventCategory] = useState<CalendarEventCategory>('school_event');
  const [eventTargetScope, setEventTargetScope] = useState<'all' | 'grade'>('all');
  const [eventTargetGrade, setEventTargetGrade] = useState('8');
  const [eventColorHex, setEventColorHex] = useState('');
  const [formError, setFormError] = useState('');

  const visibleEvents = useMemo(
    () => getVisibleCalendarEventsForUser(state, currentUser),
    [state, currentUser]
  );

  const derivedItems = useMemo(
    () => (showMeetings ? getDerivedMeetingCalendarItems(state, currentUser) : []),
    [showMeetings, state, currentUser]
  );

  const gridCells = useMemo(
    () => buildMonthGridCells(viewYear, viewMonthIndex, todayStr),
    [viewYear, viewMonthIndex, todayStr]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const cell of gridCells) {
      const list = visibleEvents.filter((ev) => isDateInEventRange(cell.dateStr, ev));
      if (list.length > 0) map.set(cell.dateStr, list);
    }
    return map;
  }, [gridCells, visibleEvents]);

  const derivedByDate = useMemo(() => {
    const map = new Map<string, DerivedCalendarItem[]>();
    for (const item of derivedItems) {
      const list = map.get(item.date);
      if (list) list.push(item);
      else map.set(item.date, [item]);
    }
    return map;
  }, [derivedItems]);

  const selectedDayEvents = useMemo(
    () => visibleEvents.filter((ev) => isDateInEventRange(selectedDateStr, ev)),
    [visibleEvents, selectedDateStr]
  );

  const selectedDayDerived = useMemo(
    () => derivedByDate.get(selectedDateStr) ?? [],
    [derivedByDate, selectedDateStr]
  );

  // Daftar agenda bulan berjalan (untuk tampilan Agenda Terdekat)
  const monthPrefix = `${viewYear}-${String(viewMonthIndex + 1).padStart(2, '0')}`;
  const monthAgendaEvents = useMemo(() => {
    const monthStart = `${monthPrefix}-01`;
    const lastDay = new Date(Date.UTC(viewYear, viewMonthIndex + 1, 0)).getUTCDate();
    const monthEnd = `${monthPrefix}-${String(lastDay).padStart(2, '0')}`;
    return visibleEvents.filter((ev) => ev.endDate >= monthStart && ev.startDate <= monthEnd);
  }, [visibleEvents, monthPrefix, viewYear, viewMonthIndex]);

  const monthAgendaDerived = useMemo(
    () => derivedItems.filter((item) => item.date.startsWith(monthPrefix)),
    [derivedItems, monthPrefix]
  );

  const handlePrevMonth = () => {
    if (viewMonthIndex === 0) {
      setViewYear((y) => y - 1);
      setViewMonthIndex(11);
    } else {
      setViewMonthIndex((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonthIndex === 11) {
      setViewYear((y) => y + 1);
      setViewMonthIndex(0);
    } else {
      setViewMonthIndex((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    setViewYear(initialDate.year);
    setViewMonthIndex(initialDate.monthIndex);
    setSelectedDateStr(todayStr);
  };

  const openCreateForm = (dateStr: string) => {
    setEditingEventId(null);
    setEventTitle('');
    setEventDesc('');
    setEventStartDate(dateStr);
    setEventEndDate(dateStr);
    setEventCategory('school_event');
    setEventTargetScope('all');
    setEventTargetGrade('8');
    setEventColorHex('');
    setFormError('');
    setShowEventForm(true);
  };

  const openEditForm = (event: CalendarEvent) => {
    setEditingEventId(event.id);
    setEventTitle(event.title);
    setEventDesc(event.description ?? '');
    setEventStartDate(event.startDate);
    setEventEndDate(event.endDate);
    setEventCategory(event.category);
    setEventTargetScope(event.targetScope);
    setEventTargetGrade(event.targetGradeLevel ?? '8');
    setEventColorHex(event.colorHex ?? '');
    setFormError('');
    setShowEventForm(true);
  };

  const handleSaveEvent = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = eventTitle.trim();
    if (!cleanTitle || !eventStartDate) {
      setFormError('Judul agenda dan tanggal mulai wajib diisi.');
      return;
    }
    const finalEnd = eventEndDate && eventEndDate >= eventStartDate ? eventEndDate : eventStartDate;

    if (editingEventId) {
      onUpdateState((prev) => ({
        ...prev,
        calendarEvents: (prev.calendarEvents ?? []).map((ev) =>
          ev.id === editingEventId
            ? {
                ...ev,
                title: cleanTitle,
                description: eventDesc.trim(),
                startDate: eventStartDate,
                endDate: finalEnd,
                category: eventCategory,
                targetScope: eventTargetScope,
                targetGradeLevel: eventTargetScope === 'grade' ? eventTargetGrade : undefined,
                colorHex: eventColorHex || undefined,
              }
            : ev
        ),
      }));
      onNotify(`Agenda "${cleanTitle}" berhasil diperbarui.`);
    } else {
      const newEvent: CalendarEvent = {
        id: createId('cal'),
        title: cleanTitle,
        description: eventDesc.trim(),
        startDate: eventStartDate,
        endDate: finalEnd,
        category: eventCategory,
        targetScope: eventTargetScope,
        targetGradeLevel: eventTargetScope === 'grade' ? eventTargetGrade : undefined,
        colorHex: eventColorHex || undefined,
        isNationalHoliday: eventCategory === 'national_holiday',
        createdAt: new Date().toISOString(),
      };
      onUpdateState((prev) => ({
        ...prev,
        calendarEvents: [...(prev.calendarEvents ?? []), newEvent],
      }));
      setSelectedDateStr(eventStartDate);
      onNotify(`Agenda "${cleanTitle}" ditambahkan ke kalender.`);
    }
    setShowEventForm(false);
    setEditingEventId(null);
  };

  const handleDeleteEvent = (event: CalendarEvent) => {
    onUpdateState((prev) => ({
      ...prev,
      calendarEvents: (prev.calendarEvents ?? []).filter((ev) => ev.id !== event.id),
    }));
    onNotify(`Agenda "${event.title}" dihapus dari kalender.`);
  };

  const handleLoadNationalHolidays = () => {
    const incoming = buildNationalHolidayEvents([2026, 2027]);
    let addedCount = 0;
    onUpdateState((prev) => {
      const res = mergeNationalHolidayEvents(prev.calendarEvents ?? [], incoming);
      addedCount = res.addedCount;
      return { ...prev, calendarEvents: res.merged };
    });
    if (addedCount > 0) {
      onNotify(`${addedCount} libur nasional & cuti bersama (2026–2027) berhasil dimuat.`);
    } else {
      onNotify('Seluruh libur nasional 2026–2027 sudah lengkap di kalender.', 'info');
    }
  };

  // Drag & Drop handlers (Super Admin)
  const handleDragStart = (e: DragEvent<HTMLElement>, event: CalendarEvent) => {
    if (!isAdmin) return;
    setDraggedEventId(event.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', event.id);
  };

  const handleDragOverCell = (e: DragEvent<HTMLDivElement>, dateStr: string) => {
    if (!isAdmin) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverDateStr !== dateStr) setDragOverDateStr(dateStr);
  };

  const handleDropOnCell = (e: DragEvent<HTMLDivElement>, targetDateStr: string) => {
    if (!isAdmin) return;
    e.preventDefault();
    const droppedId = e.dataTransfer.getData('text/plain') || draggedEventId;
    setDraggedEventId(null);
    setDragOverDateStr(null);
    if (!droppedId) return;

    const targetEvent = (state.calendarEvents ?? []).find((ev) => ev.id === droppedId);
    if (!targetEvent || targetEvent.startDate === targetDateStr) return;

    const moved = moveCalendarEventToDate(targetEvent, targetDateStr);
    onUpdateState((prev) => ({
      ...prev,
      calendarEvents: (prev.calendarEvents ?? []).map((ev) =>
        ev.id === droppedId ? moved : ev
      ),
    }));
    setSelectedDateStr(targetDateStr);

    const isNonHolidayOnWeekend =
      isWeekendDate(targetDateStr) &&
      moved.category !== 'holiday' &&
      moved.category !== 'national_holiday';

    onNotify(
      isNonHolidayOnWeekend
        ? `"${moved.title}" dipindahkan ke ${formatDateId(targetDateStr)} (catatan: akhir pekan).`
        : `"${moved.title}" dipindahkan ke ${formatEventDateRangeId(moved.startDate, moved.endDate)}.`,
      isNonHolidayOnWeekend ? 'info' : 'success'
    );
  };

  const handleDragEnd = () => {
    setDraggedEventId(null);
    setDragOverDateStr(null);
  };

  const formDateWarning = useMemo(() => {
    if (!eventStartDate) return null;
    if (eventCategory === 'holiday' || eventCategory === 'national_holiday') return null;
    return getHolidayWarningForDate(eventStartDate, visibleEvents);
  }, [eventStartDate, eventCategory, visibleEvents]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Kalender Pendidikan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            TA {state.config.academicYear} · Semester {state.config.activeSemester} · Libur rutin setiap Sabtu & Minggu.
            {isAdmin && ' Seret (drag & drop) agenda ke tanggal lain untuk memindahkan jadwal.'}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadNationalHolidays}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat Libur Nasional</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateForm(selectedDateStr)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Agenda</span>
            </button>
          </div>
        )}
      </div>

      {/* Form tambah / ubah agenda (Admin) */}
      {isAdmin && showEventForm && (
        <form
          onSubmit={handleSaveEvent}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {editingEventId ? 'Ubah Agenda Kalender' : 'Tambah Agenda Pendidikan'}
            </h2>
            <button
              type="button"
              onClick={() => setShowEventForm(false)}
              aria-label="Tutup form agenda"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="cal-title" className="block text-xs font-medium text-slate-700 mb-1">
                Judul Agenda
              </label>
              <input
                id="cal-title"
                type="text"
                value={eventTitle}
                onChange={(e) => {
                  setEventTitle(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="cth: STS / PTS Genap, Study Tour Kelas 8, Libur Awal Puasa"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cal-start" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Mulai
              </label>
              <input
                id="cal-start"
                type="date"
                value={eventStartDate}
                onChange={(e) => {
                  setEventStartDate(e.target.value);
                  if (!eventEndDate || eventEndDate < e.target.value) {
                    setEventEndDate(e.target.value);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cal-end" className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Selesai (Inklusif)
              </label>
              <input
                id="cal-end"
                type="date"
                min={eventStartDate}
                value={eventEndDate}
                onChange={(e) => setEventEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cal-category" className="block text-xs font-medium text-slate-700 mb-1">
                Kategori
              </label>
              <select
                id="cal-category"
                value={eventCategory}
                onChange={(e) => setEventCategory(e.target.value as CalendarEventCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                {CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {CALENDAR_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="cal-scope" className="block text-xs font-medium text-slate-700 mb-1">
                  Sasaran
                </label>
                <select
                  id="cal-scope"
                  value={eventTargetScope}
                  onChange={(e) => setEventTargetScope(e.target.value as 'all' | 'grade')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  <option value="all">Semua</option>
                  <option value="grade">Tingkat</option>
                </select>
              </div>
              {eventTargetScope === 'grade' && (
                <div>
                  <label htmlFor="cal-grade" className="block text-xs font-medium text-slate-700 mb-1">
                    Tingkat
                  </label>
                  <select
                    id="cal-grade"
                    value={eventTargetGrade}
                    onChange={(e) => setEventTargetGrade(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  >
                    <option value="7">Tingkat 7</option>
                    <option value="8">Tingkat 8</option>
                    <option value="9">Tingkat 9</option>
                  </select>
                </div>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Warna Label (Opsional)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEventColorHex('')}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    eventColorHex === ''
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Default Kategori
                </button>
                {CALENDAR_CUSTOM_COLOR_OPTIONS.map((opt) => {
                  const swatch = COLOR_CLASS_BY_HEX[opt.hex]?.swatch ?? 'bg-slate-500';
                  const active = eventColorHex === opt.hex;
                  return (
                    <button
                      key={opt.hex}
                      type="button"
                      onClick={() => setEventColorHex(opt.hex)}
                      title={opt.label}
                      aria-label={`Pilih warna ${opt.label}`}
                      className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${swatch} ${
                        active ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label htmlFor="cal-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Keterangan (Opsional)
              </label>
              <textarea
                id="cal-desc"
                rows={2}
                value={eventDesc}
                onChange={(e) => setEventDesc(e.target.value)}
                placeholder="Catatan singkat persiapan siswa atau guru..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {formDateWarning && (
            <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formDateWarning}</span>
            </p>
          )}

          {formError && (
            <p role="alert" className="text-xs text-red-700">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEventForm(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer"
            >
              {editingEventId ? 'Simpan Perubahan' : 'Simpan Agenda'}
            </button>
          </div>
        </form>
      )}

      {/* Toolbar navigasi bulan & tampilan */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Bulan sebelumnya"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <h2 className="min-w-[150px] text-center text-base font-semibold text-slate-900">
            {MONTH_NAMES_ID[viewMonthIndex]} {viewYear}
          </h2>
          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="Bulan berikutnya"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleGoToday}
            className="ml-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Hari Ini
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showMeetings}
              onChange={(e) => setShowMeetings(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-teal-700"
            />
            <span>Pertemuan & Tenggat Tugas</span>
          </label>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                viewMode === 'month'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kalender Bulanan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('agenda')}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                viewMode === 'agenda'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Agenda ({monthAgendaEvents.length + monthAgendaDerived.length})
            </button>
          </div>
        </div>
      </div>

      {/* Legenda warna */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-xs text-slate-600">
        {CATEGORY_ORDER.map((cat) => {
          const shortLabels: Record<CalendarEventCategory, string> = {
            national_holiday: 'Libur Nasional',
            holiday: 'Libur Sekolah',
            exam: 'Ujian',
            school_event: 'Kegiatan Sekolah',
            academic: 'Agenda Akademik',
          };
          return (
            <span key={cat} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className={`h-2.5 w-2.5 rounded-full ${CALENDAR_CATEGORY_META[cat].dotClass}`} />
              <span>{shortLabels[cat]}</span>
            </span>
          );
        })}
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="h-2.5 w-2.5 rounded-sm bg-rose-100 border border-rose-300" />
          <span>Sabtu–Minggu (Libur)</span>
        </span>
        {showMeetings && (
          <>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              <span>Pertemuan</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              <span>Tenggat Tugas</span>
            </span>
          </>
        )}
      </div>

      {viewMode === 'month' ? (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
          {/* Grid kalender bulanan */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <div className="min-w-[680px]">
              {/* Header hari Senin - Minggu */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
                {WEEKDAY_HEADERS_ID.map((dayName, idx) => {
                  const isWkndHeader = idx >= 5;
                  return (
                    <div
                      key={dayName}
                      className={`px-2 py-2.5 text-center text-xs font-semibold ${
                        isWkndHeader ? 'text-rose-700 bg-rose-50/70' : 'text-slate-600'
                      }`}
                    >
                      {dayName}
                      {isWkndHeader && (
                        <span className="ml-1 hidden sm:inline text-[10px] font-normal text-rose-600">
                          (Libur)
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Sel tanggal */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                {gridCells.map((cell) => {
                  const cellEvents = eventsByDate.get(cell.dateStr) ?? [];
                  const cellDerived = derivedByDate.get(cell.dateStr) ?? [];
                  const totalItems = cellEvents.length + cellDerived.length;
                  const maxVisible = 3;
                  const shownEvents = cellEvents.slice(0, maxVisible);
                  const remainingForDerived = Math.max(0, maxVisible - shownEvents.length);
                  const shownDerived = cellDerived.slice(0, remainingForDerived);
                  const overflowCount = Math.max(0, totalItems - maxVisible);

                  const isSelected = cell.dateStr === selectedDateStr;
                  const isDragOver = dragOverDateStr === cell.dateStr;

                  const bgClass = isDragOver
                    ? 'bg-teal-50/70 ring-2 ring-inset ring-teal-600'
                    : !cell.isCurrentMonth
                      ? cell.isWeekend
                        ? 'bg-rose-50/25 text-slate-400'
                        : 'bg-slate-50/60 text-slate-400'
                      : cell.isWeekend
                        ? 'bg-rose-50/50'
                        : 'bg-white';

                  return (
                    <div
                      key={cell.dateStr}
                      data-date={cell.dateStr}
                      onClick={() => setSelectedDateStr(cell.dateStr)}
                      onDragOver={(e) => handleDragOverCell(e, cell.dateStr)}
                      onDragLeave={() => {
                        if (dragOverDateStr === cell.dateStr) setDragOverDateStr(null);
                      }}
                      onDrop={(e) => handleDropOnCell(e, cell.dateStr)}
                      className={`min-h-[104px] p-1.5 flex flex-col gap-1 transition-colors cursor-pointer ${bgClass} ${
                        isSelected && !isDragOver ? 'ring-2 ring-inset ring-blue-600' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums ${
                            cell.isToday
                              ? 'bg-[#1D4ED8] text-white'
                              : !cell.isCurrentMonth
                                ? 'text-slate-400'
                                : cell.isWeekend
                                  ? 'text-rose-700'
                                  : 'text-slate-800'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                        {cell.isWeekend && cell.isCurrentMonth && cellEvents.length === 0 && (
                          <span className="text-[10px] font-medium text-rose-500 pr-0.5">
                            Libur
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5">
                        {shownEvents.map((ev) => {
                          const colors = getEventColorClasses(ev);
                          const isDragging = draggedEventId === ev.id;
                          return (
                            <div
                              key={`${cell.dateStr}-${ev.id}`}
                              draggable={isAdmin}
                              onDragStart={(e) => handleDragStart(e, ev)}
                              onDragEnd={handleDragEnd}
                              title={`${ev.title} (${formatEventDateRangeId(ev.startDate, ev.endDate)})${isAdmin ? ' — seret untuk memindahkan' : ''}`}
                              className={`flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-tight truncate ${colors.chip} ${
                                isAdmin ? 'cursor-grab active:cursor-grabbing' : ''
                              } ${isDragging ? 'opacity-40' : ''}`}
                            >
                              {isAdmin && (
                                <GripVertical className="h-2.5 w-2.5 shrink-0 opacity-60" aria-hidden="true" />
                              )}
                              <span className="truncate">{ev.title}</span>
                            </div>
                          );
                        })}

                        {shownDerived.map((item) => (
                          <div
                            key={item.id}
                            title={`${item.title} (${item.subtitle})`}
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium leading-tight truncate ${
                              item.type === 'meeting'
                                ? 'bg-sky-50 text-sky-900 border-sky-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            {item.title}
                          </div>
                        ))}

                        {overflowCount > 0 && (
                          <p className="px-1 text-[10px] font-medium text-slate-500">
                            +{overflowCount} lainnya
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Panel detail tanggal terpilih */}
          <aside className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {getWeekdayNameId(selectedDateStr)}
                </p>
                <h3 className="text-base font-semibold text-slate-900">
                  {formatDateId(selectedDateStr)}
                </h3>
                {isWeekendDate(selectedDateStr) && (
                  <p className="mt-0.5 text-[11px] font-medium text-rose-700">
                    Libur rutin akhir pekan (Sabtu/Minggu)
                  </p>
                )}
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => openCreateForm(selectedDateStr)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#115E59] cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Agenda</span>
                </button>
              )}
            </div>

            {selectedDayEvents.length === 0 && selectedDayDerived.length === 0 ? (
              <div className="py-6 text-center space-y-1">
                <CalendarDays className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="text-xs text-slate-500">
                  {isWeekendDate(selectedDateStr)
                    ? 'Tidak ada agenda khusus (hari libur akhir pekan).'
                    : 'Belum ada agenda terjadwal pada tanggal ini.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {selectedDayEvents.map((ev) => {
                  const meta = CALENDAR_CATEGORY_META[ev.category];
                  const colors = getEventColorClasses(ev);
                  return (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-200 p-3 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${colors.chip}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${colors.dot}`} />
                          {meta.label}
                        </span>
                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditForm(ev)}
                              aria-label={`Ubah agenda ${ev.title}`}
                              className="p-1 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(ev)}
                              aria-label={`Hapus agenda ${ev.title}`}
                              className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {formatEventDateRangeId(ev.startDate, ev.endDate)}
                        {ev.targetScope === 'grade' && ev.targetGradeLevel
                          ? ` · Tingkat ${ev.targetGradeLevel}`
                          : ''}
                      </p>
                      {ev.description && (
                        <p className="text-xs text-slate-600 leading-relaxed">{ev.description}</p>
                      )}
                    </div>
                  );
                })}

                {selectedDayDerived.map((item) => {
                  const warn = getHolidayWarningForDate(item.date, visibleEvents);
                  return (
                    <div
                      key={item.id}
                      className={`rounded-lg border p-3 space-y-1 ${
                        item.type === 'meeting'
                          ? 'border-sky-200 bg-sky-50/50'
                          : 'border-amber-200 bg-amber-50/50'
                      }`}
                    >
                      <span
                        className={`inline-block text-[10px] font-semibold uppercase tracking-wide ${
                          item.type === 'meeting' ? 'text-sky-800' : 'text-amber-800'
                        }`}
                      >
                        {item.type === 'meeting' ? 'Pertemuan Kelas' : 'Tenggat Tugas'}
                      </span>
                      <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                      <p className="text-[11px] text-slate-600">{item.subtitle}</p>
                      {warn && (
                        <p className="flex items-start gap-1 pt-0.5 text-[10px] text-rose-700">
                          <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{warn}</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      ) : (
        /* Tampilan Daftar Agenda Bulan Ini */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {monthAgendaEvents.length === 0 && monthAgendaDerived.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CalendarDays className="mx-auto h-7 w-7 text-slate-300" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700">
                Belum ada agenda pada bulan {MONTH_NAMES_ID[viewMonthIndex]} {viewYear}.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {monthAgendaEvents.map((ev) => {
                const meta = CALENDAR_CATEGORY_META[ev.category];
                const colors = getEventColorClasses(ev);
                return (
                  <div
                    key={ev.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${colors.chip}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${colors.dot}`} />
                          {meta.label}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          {formatEventDateRangeId(ev.startDate, ev.endDate)}
                        </span>
                        {ev.targetScope === 'grade' && ev.targetGradeLevel && (
                          <span className="text-xs text-slate-500">
                            · Tingkat {ev.targetGradeLevel}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{ev.title}</h3>
                      {ev.description && (
                        <p className="text-xs text-slate-600">{ev.description}</p>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditForm(ev)}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev)}
                          className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {monthAgendaDerived.map((item) => {
                const warn = getHolidayWarningForDate(item.date, visibleEvents);
                return (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/40"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                            item.type === 'meeting'
                              ? 'bg-sky-50 text-sky-900 border-sky-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {item.type === 'meeting' ? 'Pertemuan Kelas' : 'Tenggat Tugas'}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          {formatDateId(item.date)}
                        </span>
                        <span className="text-xs text-slate-500">· {item.subtitle}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900">{item.title}</p>
                      {warn && (
                        <p className="flex items-center gap-1 text-xs text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{warn}</span>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <p className="text-[11px] text-slate-500 px-1">
        Catatan: Libur nasional & cuti bersama bawaan (2026–2027) mengacu pada SKB 3 Menteri. Super Admin dapat memindahkan tanggal (drag & drop), menambah, mengubah warna, atau menyesuaikan hari libur sesuai ketetapan dinas/sekolah.
      </p>
    </div>
  );
}
