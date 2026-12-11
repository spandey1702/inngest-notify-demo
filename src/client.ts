import { Inngest, eventType, staticSchema } from "inngest";

export const inngest = new Inngest({
  id: "notify-demo",
  // Local only: talk to the Inngest dev server, never Inngest Cloud.
  isDev: true,
});

export const materialUploaded = eventType("course/material.uploaded", {
  schema: staticSchema<{ courseId: string; materialId: string; title: string }>(),
});

export type NotificationRequest = {
  notificationId: string;
  learnerId: string;
  email: string;
  courseId: string;
  materialId: string;
  title: string;
  requestedAt: number;
};

export const notificationRequested = eventType("notification/requested", {
  schema: staticSchema<NotificationRequest>(),
});

export const notificationDelivered = eventType("notification/delivered", {
  schema: staticSchema<{ notificationId: string; deliveredAt: number; attempts: number }>(),
});
