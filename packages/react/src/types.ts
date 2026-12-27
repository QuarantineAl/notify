// What notify's /v1/me answers (QuarantineAl/notify, service/src/inbox).
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string;
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPage {
  items: NotificationItem[];
  nextCursor: string | null;
}
