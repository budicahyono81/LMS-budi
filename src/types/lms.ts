export type UserRole =
  | 'super_admin'
  | 'kepala_sekolah'
  | 'guru'
  | 'siswa'
  | 'orang_tua';

export interface SchoolConfig {
  schoolName: string;
  schoolLogoUrl?: string;
  npsn: string;
  academicYear: string;
  activeSemester: 'Ganjil' | 'Genap';
  meetingsEnabled: boolean;
  minQuizScore: number;
  strictSequentialLocking: boolean;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  username?: string;
  passwordHash?: string;
  passwordUpdatedAt?: string;
  role: UserRole;
  identifier: string; // NIP / NISN / ID
  classId?: string; // Primary class for siswa
  linkedStudentIds?: string[]; // For orang_tua
  active: boolean;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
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

export interface QuizQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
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
    meetUrl: string;
    scheduleText: string;
    topic: string;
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
  teacherFeedback?: string;
  teacherVerified?: boolean;
  verificationStatus?: QuizVerificationStatus;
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

export interface LMSState {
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
