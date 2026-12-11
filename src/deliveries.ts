// In-memory delivery tracking, one record per notification.
// Kept in the app process so the demo script can read it over HTTP.

export type DeliveryStatus = "pending" | "delivered" | "failed";
export type SlaStatus = "waiting" | "met" | "breached";

export type Delivery = {
  notificationId: string;
  learnerId: string;
  email: string;
  requestedAt: number;
  attempts: { at: number; ok: boolean; error?: string; inngestAttempt: number }[];
  status: DeliveryStatus;
  deliveredAt?: number;
  sla: SlaStatus;
  slaCheckedAt?: number;
};

export class DeliveryStore {
  private records = new Map<string, Delivery>();

  ensure(notificationId: string, learnerId: string, email: string, requestedAt: number): Delivery {
    let d = this.records.get(notificationId);
    if (!d) {
      d = { notificationId, learnerId, email, requestedAt, attempts: [], status: "pending", sla: "waiting" };
      this.records.set(notificationId, d);
    }
    return d;
  }

  get(notificationId: string): Delivery | undefined {
    return this.records.get(notificationId);
  }

  all(): Delivery[] {
    return [...this.records.values()];
  }

  clear(): void {
    this.records.clear();
  }
}
