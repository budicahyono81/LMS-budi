import type { CalendarEvent } from '../types/lms';

interface RawNationalHoliday {
  date: string; // YYYY-MM-DD
  title: string;
  kind: 'national' | 'cuti';
}

/**
 * Daftar Libur Nasional & Cuti Bersama Indonesia (SKB 3 Menteri).
 * - 2026: SKB 3 Menteri Nomor 1497, 2, 5 Tahun 2025
 * - 2027: SKB 3 Menteri Nomor 1205, 3 Tahun 2026 (tanggal libur nasional & cuti bersama terkonfirmasi)
 * Super Admin dapat menyesuaikan, memindahkan (drag & drop), atau menghapus tanggal sesuai kebijakan dinas/sekolah.
 */
export const INDONESIA_NATIONAL_HOLIDAYS: RawNationalHoliday[] = [
  // === 2026 Libur Nasional ===
  { date: '2026-01-01', title: 'Tahun Baru 2026 Masehi', kind: 'national' },
  { date: '2026-01-16', title: 'Isra Mikraj Nabi Muhammad SAW', kind: 'national' },
  { date: '2026-02-16', title: 'Cuti Bersama Imlek 2577 Kongzili', kind: 'cuti' },
  { date: '2026-02-17', title: 'Tahun Baru Imlek 2577 Kongzili', kind: 'national' },
  { date: '2026-03-18', title: 'Cuti Bersama Hari Suci Nyepi', kind: 'cuti' },
  { date: '2026-03-19', title: 'Hari Suci Nyepi (Tahun Baru Saka 1948)', kind: 'national' },
  { date: '2026-03-20', title: 'Cuti Bersama Idulfitri 1447 H', kind: 'cuti' },
  { date: '2026-03-21', title: 'Hari Raya Idulfitri 1447 H', kind: 'national' },
  { date: '2026-03-22', title: 'Hari Raya Idulfitri 1447 H', kind: 'national' },
  { date: '2026-03-23', title: 'Cuti Bersama Idulfitri 1447 H', kind: 'cuti' },
  { date: '2026-03-24', title: 'Cuti Bersama Idulfitri 1447 H', kind: 'cuti' },
  { date: '2026-04-03', title: 'Wafat Yesus Kristus (Jumat Agung)', kind: 'national' },
  { date: '2026-04-05', title: 'Kebangkitan Yesus Kristus (Paskah)', kind: 'national' },
  { date: '2026-05-01', title: 'Hari Buruh Internasional', kind: 'national' },
  { date: '2026-05-14', title: 'Kenaikan Yesus Kristus', kind: 'national' },
  { date: '2026-05-15', title: 'Cuti Bersama Kenaikan Yesus Kristus', kind: 'cuti' },
  { date: '2026-05-27', title: 'Hari Raya Iduladha 1447 H', kind: 'national' },
  { date: '2026-05-28', title: 'Cuti Bersama Iduladha 1447 H', kind: 'cuti' },
  { date: '2026-05-31', title: 'Hari Raya Waisak 2570 BE', kind: 'national' },
  { date: '2026-06-01', title: 'Hari Lahir Pancasila', kind: 'national' },
  { date: '2026-06-16', title: 'Tahun Baru Islam 1448 H', kind: 'national' },
  { date: '2026-08-17', title: 'Hari Proklamasi Kemerdekaan RI', kind: 'national' },
  { date: '2026-08-25', title: 'Maulid Nabi Muhammad SAW', kind: 'national' },
  { date: '2026-12-24', title: 'Cuti Bersama Hari Raya Natal', kind: 'cuti' },
  { date: '2026-12-25', title: 'Hari Raya Natal', kind: 'national' },

  // === 2027 Libur Nasional & Cuti Bersama Terkonfirmasi ===
  { date: '2027-01-01', title: 'Tahun Baru 2027 Masehi', kind: 'national' },
  { date: '2027-01-05', title: 'Isra Mikraj Nabi Muhammad SAW 1448 H', kind: 'national' },
  { date: '2027-02-05', title: 'Cuti Bersama Imlek 2578 Kongzili', kind: 'cuti' },
  { date: '2027-02-06', title: 'Tahun Baru Imlek 2578 Kongzili', kind: 'national' },
  { date: '2027-03-08', title: 'Hari Suci Nyepi (Tahun Baru Saka 1949)', kind: 'national' },
  { date: '2027-03-09', title: 'Cuti Bersama Idulfitri 1448 H', kind: 'cuti' },
  { date: '2027-03-10', title: 'Hari Raya Idulfitri 1448 H', kind: 'national' },
  { date: '2027-03-11', title: 'Hari Raya Idulfitri 1448 H', kind: 'national' },
  { date: '2027-03-12', title: 'Cuti Bersama Idulfitri 1448 H', kind: 'cuti' },
  { date: '2027-03-15', title: 'Cuti Bersama Idulfitri 1448 H', kind: 'cuti' },
  { date: '2027-03-25', title: 'Cuti Bersama Wafat Yesus Kristus', kind: 'cuti' },
  { date: '2027-03-26', title: 'Wafat Yesus Kristus (Jumat Agung)', kind: 'national' },
  { date: '2027-03-28', title: 'Kebangkitan Yesus Kristus (Paskah)', kind: 'national' },
  { date: '2027-05-01', title: 'Hari Buruh Internasional', kind: 'national' },
  { date: '2027-05-06', title: 'Kenaikan Yesus Kristus', kind: 'national' },
  { date: '2027-05-17', title: 'Hari Raya Iduladha 1448 H', kind: 'national' },
  { date: '2027-05-20', title: 'Hari Raya Waisak 2571 BE', kind: 'national' },
  { date: '2027-06-01', title: 'Hari Lahir Pancasila', kind: 'national' },
  { date: '2027-06-06', title: 'Tahun Baru Islam 1449 H', kind: 'national' },
  { date: '2027-08-15', title: 'Maulid Nabi Muhammad SAW 1449 H', kind: 'national' },
  { date: '2027-08-17', title: 'Hari Proklamasi Kemerdekaan RI', kind: 'national' },
  { date: '2027-12-25', title: 'Hari Raya Natal', kind: 'national' },
];

export const AVAILABLE_HOLIDAY_YEARS = [2026, 2027] as const;

export function buildNationalHolidayEvents(
  years: number[] = [...AVAILABLE_HOLIDAY_YEARS]
): CalendarEvent[] {
  const yearSet = new Set(years.map(String));
  return INDONESIA_NATIONAL_HOLIDAYS.filter((item) =>
    yearSet.has(item.date.slice(0, 4))
  ).map((item) => {
    const slug = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    return {
      id: `nat-${item.date}-${slug}`,
      title: item.title,
      description:
        item.kind === 'cuti'
          ? 'Cuti bersama nasional berdasarkan SKB 3 Menteri. Dapat disesuaikan oleh admin sekolah.'
          : 'Hari libur nasional resmi berdasarkan SKB 3 Menteri.',
      startDate: item.date,
      endDate: item.date,
      category: item.kind === 'cuti' ? 'holiday' : 'national_holiday',
      targetScope: 'all',
      isNationalHoliday: true,
      createdAt: `${item.date}T00:00:00.000Z`,
    };
  });
}
