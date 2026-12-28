import React from "react";
import { X, Bell, Trash2 } from "lucide-react";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  type: "system" | "study" | "quiz" | "sync";
}

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkAllAsRead: () => void;
  onDeleteNotification?: (id: string) => void;
  onClearRead?: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllAsRead,
  onDeleteNotification,
  onClearRead,
}) => {
  if (!isOpen) return null;

  const hasRead = notifications.some((n) => n.read);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start justify-end p-4 pt-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 text-slate-900 dark:text-slate-100 relative shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-teal-500" />
            <h2 className="text-sm font-bold">Notifications</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onMarkAllAsRead}
              className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
            >
              Mark all read
            </button>
            {onClearRead && hasRead && (
              <button
                onClick={onClearRead}
                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
              >
                Clear read
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="space-y-3 max-h-80 overflow-y-auto text-xs">
          {notifications.length === 0 ? (
            <p className="py-8 text-center text-slate-500">No notifications right now.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`p-3 rounded-xl border transition-all ${
                  n.read
                    ? "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800"
                    : "bg-teal-50/80 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800"
                }`}
              >
                <div className="flex items-start justify-between gap-2 font-bold text-slate-900 dark:text-white">
                  <span>{n.title}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-slate-400 font-normal">{n.timestamp}</span>
                    {onDeleteNotification && (
                      <button
                        onClick={() => onDeleteNotification(n.id)}
                        className="p-0.5 rounded text-slate-400 hover:text-rose-600"
                        title="Delete notification"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-slate-600 dark:text-slate-300 text-[11px] mt-1 leading-relaxed">
                  {n.message}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
