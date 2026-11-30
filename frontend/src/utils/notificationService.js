/**
 * Notification Service for Campus Capture
 *
 * Notifications live in MongoDB behind the API and are read by every role
 * through the same role-neutral endpoints (`/notifications`): the server scopes
 * each list to the signed-in user, so a Dean receives review-queue updates and
 * a teacher receives decisions about their own events.
 *
 * A small localStorage cache keeps the bell populated while the API is
 * unreachable. Whenever the server answers, its list is the truth, so a
 * notification it deletes (say, with its event) disappears here too.
 *
 * The browser no longer creates notifications of its own: the event-day
 * reminders it used to build could only describe events that had already
 * happened, since events are recorded after they take place.
 */
import { apiJson } from "../services/api";

const STORAGE_PREFIX = "cc_teacher_notifs_";

/** Ids an older version minted in the browser for reminders the server never
 * stored: never sent to the API (mark read / delete stay local for them). */
const LOCAL_ID_PREFIX = "notif_";

/**
 * Format relative time (e.g., "5m ago", "2h ago", "Yesterday")
 */
export function timeAgo(isoDate) {
  if (!isoDate) return "";
  try {
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHour < 24) return `${diffHour}h ago`;
    if (diffDay === 1) return "Yesterday";
    if (diffDay < 7) return `${diffDay}d ago`;
    return d.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function getLocalNotifications(userId) {
  if (!userId || typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalNotifications(userId, list) {
  if (!userId || typeof window === "undefined") return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(list.slice(0, 100)));
  } catch (err) {
    console.error("Failed to save local notifications:", err);
  }
}

const newestFirst = (a, b) =>
  new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();

/**
 * All notifications for the signed-in user, newest first.
 *
 * When the server answers, its list is the truth (a reminder an older version
 * left unsynced in this browser is dropped). When it does not, the last
 * cached list is shown.
 */
export async function fetchNotifications(userId) {
  if (!userId) return [];

  let server;
  try {
    const data = await apiJson("/notifications");
    server = Array.isArray(data?.notifications) ? data.notifications : [];
  } catch (err) {
    console.warn("Notifications unavailable, showing the cached list:", err);
    return getLocalNotifications(userId).sort(newestFirst);
  }

  const list = [...server].sort(newestFirst);
  saveLocalNotifications(userId, list);
  return list;
}

/** @deprecated Kept for older imports; every role now uses fetchNotifications. */
export const fetchTeacherNotifications = fetchNotifications;

/**
 * Mark a single notification as read
 */
export async function markNotificationAsRead(userId, notificationId) {
  if (!userId || !notificationId) return;

  const now = new Date().toISOString();

  if (!String(notificationId).startsWith(LOCAL_ID_PREFIX)) {
    try {
      await apiJson(`/notifications/${notificationId}/read`, { method: "PATCH" });
    } catch (err) {
      console.warn("Mark as read DB update warning:", err);
    }
  }

  const list = getLocalNotifications(userId);
  saveLocalNotifications(
    userId,
    list.map((n) => (n.id === notificationId ? { ...n, is_read: true, read_at: now } : n))
  );
}

/**
 * Mark all notifications as read for the signed-in user
 */
export async function markAllNotificationsAsRead(userId) {
  if (!userId) return;

  const now = new Date().toISOString();

  try {
    await apiJson("/notifications/read-all", { method: "PATCH" });
  } catch (err) {
    console.warn("Mark all read DB update warning:", err);
  }

  const list = getLocalNotifications(userId);
  saveLocalNotifications(
    userId,
    list.map((n) => ({ ...n, is_read: true, read_at: n.read_at || now }))
  );
}

/**
 * Delete a single notification for the signed-in user
 */
export async function deleteNotification(userId, notificationId) {
  if (!userId || !notificationId) return;

  if (!String(notificationId).startsWith(LOCAL_ID_PREFIX)) {
    try {
      await apiJson(`/notifications/${notificationId}`, { method: "DELETE" });
    } catch (err) {
      console.warn("Delete notification DB update warning:", err);
    }
  }

  const list = getLocalNotifications(userId);
  saveLocalNotifications(
    userId,
    list.filter((n) => n.id !== notificationId)
  );
}

/**
 * Clear all notifications for the signed-in user
 */
export async function clearAllNotifications(userId) {
  if (!userId) return;

  try {
    await apiJson("/notifications", { method: "DELETE" });
  } catch (err) {
    console.warn("Clear all notifications DB update warning:", err);
  }

  saveLocalNotifications(userId, []);
}
