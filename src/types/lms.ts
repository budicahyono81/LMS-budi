export type UserRole =
  | 'super_admin'
  | 'kepala_sekolah'
  | 'guru'
  | 'siswa'
  | 'orang_tua';

export interface SessionPolicy {
  enabled: boolean;
  studentParentMaxDays: number; // 1–30 hari (default 14)
  staffMaxHours: number; // 1–72 jam (default 24)
  staffIdleMinutes: number; // 0 (nonaktif) atau 15–480 menit (default 180)
}

export interface StoredSessionMeta {
  userId: string;
  loginAt: string; // ISO timestamp
  lastActiveAt: string; // ISO timestamp
  sharedDevice: boolean;
  authMode?: 'local' | 'google';
}

export interface SchoolConfig {
  schoolName: string;
  schoolLogoUrl?: string;
  npsn: string;
  academicYear: string;
  activeSemester: 'Ganjil' | 'Genap';
  meetingsEnabled: boolean;
  minQuizScore: number;
  strictSequentialLocking: boolean;
  sessionPolicy?: SessionPolicy;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  username?: string;
  passwordHash?: string;
  passwordUpdatedAt?: string;
  role: UserRole;
  identifier: string; // NIP / NIS / ID
  classId?: string; // Primary class for siswa
  linkedStudentIds?: string[]; // For orang_tua
  active: boolean;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
  cohortCode?: string; // Kode angkatan tetap lintas tahun, misal 2026-A
  entryYear?: number; // Tahun masuk angkatan, misal 2026
  isGraduated?: boolean; // True jika angkatan sudah lulus (Alumni)
  graduatedYear?: number; // Tahun kelulusan
  homeroomTeacherId?: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string;
}

export interface TeacherAssignment {
  id: string;
  teacherId: string;
  subjectId: string;
  classId: string;
}

export type QuizQuestionType = 'single' | 'multiple' | 'true_false';

export interface QuizQuestion {
  id: string;
  type?: QuizQuestionType;
  question: string;
  imageUrl?: string;
  options: string[];
  correctIndex: number;
  correctIndices?: number[];
}

export interface MaterialItem {
  id: string;
  title: string;
  description: string;
  url: string;
}

export interface Meeting {
  id: string;
  subjectId: string;
  classId: string;
  orderNumber: number; // 1, 2, 3, ...
  title: string;
  summary: string;
  scheduledDate: string; // YYYY-MM-DD
  active: boolean;
  attendance: {
    isOpen: boolean;
    note: string;
  };
  material: {
    title: string;
    description: string;
    url: string;
  };
  materials?: MaterialItem[];
  assignment: {
    title: string;
    instructions: string;
    questionUrl: string; // optional external url
    dueDate: string; // YYYY-MM-DD
  };
  quiz: {
    mode: 'link' | 'json';
    title: string;
    externalUrl: string;
    minQuizScore?: number;
    questions: QuizQuestion[];
  };
  discussion: {
    meetUrl?: string;
    promptImageUrl?: string;
    referenceUrl?: string;
    scheduleText: string;
    topic: string;
  };
  onlineMeet?: {
    url: string;
    scheduleText: string;
    note: string;
  };
}

export type AttendanceStatus = 'hadir' | 'izin' | 'sakit';

export interface AttendanceRecord {
  id: string;
  meetingId: string;
  studentId: string;
  status: AttendanceStatus;
  recordedAt: string; // ISO timestamp
}

export interface MaterialCompletion {
  id: string;
  meetingId: string;
  studentId: string;
  completedAt: string; // ISO timestamp
}

export interface AssignmentSubmission {
  id: string;
  meetingId: string;
  studentId: string;
  answerUrl: string;
  note: string;
  submittedAt: string; // ISO timestamp
  score: number | null;
  feedback: string;
  gradedAt?: string;
  gradedByTeacherId?: string;
}

export type QuizVerificationStatus = 'pending' | 'verified';

export interface QuizAttempt {
  id: string;
  meetingId: string;
  studentId: string;
  score: number;
  passed: boolean;
  submittedAt: string; // ISO timestamp
  mode: 'link' | 'json';
  selectedAnswers?: number[];
  selectedAnswersByQuestion?: Record<string, number[]>;
  attemptNumber?: number;
  teacherFeedback?: string;
  teacherVerified?: boolean;
  verificationStatus?: QuizVerificationStatus;
  remedialUnlocked?: boolean;
  gradedAt?: string;
}

export interface DiscussionParticipation {
  id: string;
  meetingId: string;
  studentId: string;
  joinedAt: string; // ISO timestamp
  note: string;
  score?: number | null;
  teacherFeedback?: string;
}

export interface DiscussionMessage {
  id: string;
  threadId: string;
  authorId: string;
  authorRole: 'guru' | 'siswa';
  content: string;
  createdAt: string; // ISO timestamp
  replyToMessageId?: string;
  replyToAuthorName?: string;
  replyToSnippet?: string;
}

export interface DiscussionThread {
  id: string;
  subjectId: string;
  classId: string;
  meetingId?: string;
  teacherId: string;
  question: string;
  promptImageUrl?: string;
  referenceUrl?: string;
  isOpen: boolean;
  createdAt: string; // ISO timestamp
  messages: DiscussionMessage[];
}

export type AnnouncementTargetScope = 'all' | 'grade' | 'class';

export interface Announcement {
  id: string;
  title: string;
  content: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  targetScope: AnnouncementTargetScope;
  targetGradeLevel?: string; // '7' | '8' | '9' saat targetScope === 'grade'
  targetClassId?: string; // saat targetScope === 'class'
  isPinned?: boolean;
  createdAt: string; // ISO timestamp
}

export type CalendarEventCategory =
  | 'national_holiday'
  | 'holiday'
  | 'exam'
  | 'school_event'
  | 'academic';

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inklusif)
  category: CalendarEventCategory;
  targetScope: 'all' | 'grade';
  targetGradeLevel?: string; // '7' | '8' | '9' saat targetScope === 'grade'
  colorHex?: string; // Warna kustom opsional
  isNationalHoliday?: boolean;
  createdAt: string; // ISO timestamp
}

export interface AppliedPatchRecord {
  id: string;
  version: string;
  title: string;
  summary: string;
  type: 'migration' | 'data_patch';
  appliedAt: string; // ISO timestamp
}

export interface SystemSnapshotMeta {
  id: string;
  label: string;
  reason: 'pre_patch' | 'pre_restore' | 'manual';
  createdAt: string; // ISO timestamp
  appVersion: string;
  schemaVersion: number;
  sizeBytes: number;
}

export interface SystemPatchPackage {
  format: 'lms-sekolah-ringan-patch';
  patchId: string;
  version: string;
  title: string;
  description: string;
  releasedAt: string; // ISO timestamp or YYYY-MM-DD
  calendarEvents?: CalendarEvent[];
  announcements?: Announcement[];
  subjects?: Subject[];
}

export interface LMSState {
  schemaVersion?: number;
  appVersion?: string;
  appliedPatches?: AppliedPatchRecord[];
  config: SchoolConfig;
  users: UserAccount[];
  classes: SchoolClass[];
  subjects: Subject[];
  teacherAssignments: TeacherAssignment[];
  meetings: Meeting[];
  attendanceRecords: AttendanceRecord[];
  materialCompletions: MaterialCompletion[];
  assignmentSubmissions: AssignmentSubmission[];
  quizAttempts: QuizAttempt[];
  discussionParticipations: DiscussionParticipation[];
  discussionThreads?: DiscussionThread[];
  announcements?: Announcement[];
  calendarEvents?: CalendarEvent[];
}

export type ActivityKey =
  | 'attendance'
  | 'material'
  | 'assignment'
  | 'quiz'
  | 'discussion';

export interface StudentMeetingProgress {
  meetingId: string;
  orderNumber: number;
  isUnlocked: boolean;
  isCompleted: boolean;
  percent: number;
  completedCount: number;
  totalCount: number;
  activities: Record<ActivityKey, boolean>;
  missingLabels: string[];
  lockReason: string | null;
}

export type LinkSourceType =
  | 'youtube'
  | 'gdrive'
  | 'gdocs'
  | 'gslides'
  | 'gforms'
  | 'gmeet'
  | 'zoom'
  | 'canva'
  | 'quizizz'
  | 'wordwall'
  | 'general';

export interface LinkBadgeInfo {
  type: LinkSourceType;
  label: string;
  hostname: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'success' | 'error' | 'info';
}
