// Fake enrollment data. In the real pipeline this came from the LMS database.
// Each learner has a notification preference, and opted-out learners are skipped.

export type Learner = {
  id: string;
  email: string;
  notifyOnUpload: boolean;
};

const enrollments: Record<string, Learner[]> = {
  "course-101": [
    { id: "l-ana", email: "ana@example.test", notifyOnUpload: true },
    { id: "l-ben", email: "ben@example.test", notifyOnUpload: true },
    { id: "l-chen", email: "chen@example.test", notifyOnUpload: false },
    { id: "l-dev", email: "dev@example.test", notifyOnUpload: true },
    { id: "l-eli", email: "eli@example.test", notifyOnUpload: true },
    { id: "l-fay", email: "fay@example.test", notifyOnUpload: true },
  ],
  "course-202": [
    { id: "l-gus", email: "gus@example.test", notifyOnUpload: true },
    { id: "l-hal", email: "bounce@example.test", notifyOnUpload: true },
  ],
};

export function learnersToNotify(courseId: string): Learner[] {
  return (enrollments[courseId] ?? []).filter((l) => l.notifyOnUpload);
}
