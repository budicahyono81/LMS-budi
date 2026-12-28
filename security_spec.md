# Security Specification — LMS Sekolah Ringan (Firestore Rules)

## 1. Data Invariants
1. Every document inside `/schools/{schoolId}/*` belongs to a valid existing parent school document (`/schools/{schoolId}`).
2. All document IDs (`schoolId`, `memberId`, `classId`, `subjectId`, `assignmentId`, `meetingId`, `announcementId`, `eventId`, `recordId`, `threadId`, `uid`) match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
3. Only verified Google accounts (`request.auth.token.email_verified == true`) may perform writes or access school data.
4. Personal Identifiable Information (`email`, `identifier`, `linkedStudentIds`) in `/userDirectory/{uid}` and `/schools/{schoolId}/members/{memberId}` is never readable by arbitrary authenticated users outside the owner or verified school admins/teachers.
5. Role escalation is forbidden: non-admin users cannot create `/admins/{uid}`, modify `role` on `/userDirectory/{uid}`, or overwrite school configuration fields.
6. All `updatedAt` timestamps on write must equal `request.time` (server timestamp), and `createdAt` is immutable on update.
7. All `allow list` rules explicitly enforce identity or school membership on the rule side (`resource.data` / parent membership lookup).

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated read/write** to `/schools/smp-nusantara-1` -> DENIED.
2. **Unverified email admin spoof** (`email: "budicahyono81@guru.smp.belajar.id"`, `email_verified: false`) writing to `/admins/{uid}` -> DENIED.
3. **Self-assigned role escalation** creating `/userDirectory/{uid}` with `role: "super_admin"` by a non-admin user -> DENIED.
4. **Cross-user PII scrape** (`get /userDirectory/{otherUid}`) by a non-admin user -> DENIED.
5. **Blanket list query** (`list /userDirectory`) by a non-admin user -> DENIED.
6. **Shadow field injection** creating `/schools/{schoolId}/subjects/{id}` with extra field `isOfficial: true` -> DENIED.
7. **ID poisoning** creating `/schools/{schoolId}/classes/{1.5KB_invalid_chars}` -> DENIED.
8. **Type/size poisoning** updating `schoolName` to a 5000-char string or boolean -> DENIED.
9. **Client-forged timestamp** creating `/schools/{schoolId}/calendarEvents/{id}` with `updatedAt` != `request.time` -> DENIED.
10. **Immutable field overwrite** updating `ownerUid` or `createdAt` on `/schools/{schoolId}` by a non-admin -> DENIED.
11. **Orphaned subcollection write** creating a meeting under non-existent `/schools/ghost-school/meetings/m1` -> DENIED.
12. **Unbounded array payload** creating a `SchoolMember` with `linkedStudentIds` containing 50 entries (> max 10) -> DENIED.
