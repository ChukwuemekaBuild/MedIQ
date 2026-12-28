import React from "react";
import { BookOpen, ClipboardCheck, Home, MessageSquare, User } from "lucide-react";

interface MobileBottomNavProps {
  currentTab: string;
  isSignedIn?: boolean;
  isProfileOpen?: boolean;
  onSelectTab: (tab: string) => void;
  onOpenProfile: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  isSignedIn = false,
  isProfileOpen = false,
  onSelectTab,
  onOpenProfile,
}) => {
  const isHome = currentTab === "landing" || currentTab === "student-dashboard";
  const isCbt = ["quiz-engine", "past-questions", "challenges"].includes(currentTab);
  const isLearn = [
    "course-library",
    "flashcards",
    "analytics",
    "study-planner",
    "ai-tutor",
    "explore",
    "question-generator",
    "notes-resources",
    "practitioner-dashboard",
  ].includes(currentTab);
  const isCommunity = ["community", "study-groups"].includes(currentTab);

  const navigate = (tab: string) => {
    onSelectTab(tab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const navButtons = [
    {
      id: "home",
      label: "Home",
      active: isHome && !isProfileOpen,
      icon: Home,
      onClick: () => navigate(isSignedIn ? "student-dashboard" : currentTab === "landing" ? "student-dashboard" : "landing"),
    },
    {
      id: "cbt",
      label: "CBT",
      active: isCbt && !isProfileOpen,
      icon: ClipboardCheck,
      onClick: () => navigate("quiz-engine"),
    },
    {
      id: "learn",
      label: "Learn",
      active: isLearn && !isProfileOpen,
      icon: BookOpen,
      onClick: () => navigate("course-library"),
    },
    {
      id: "community",
      label: "Community",
      active: isCommunity && !isProfileOpen,
      icon: MessageSquare,
      onClick: () => navigate("community"),
    },
    {
      id: "profile",
      label: "Profile",
      active: isProfileOpen,
      icon: User,
      onClick: onOpenProfile,
    },
  ];

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-1.5 pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div className="grid grid-cols-5 h-16 items-center">
        {navButtons.map((btn) => {
          const Icon = btn.icon;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={btn.onClick}
              aria-current={btn.active ? "page" : undefined}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 py-1 rounded-xl transition-colors relative ${
                btn.active
                  ? "text-teal-600 dark:text-teal-400 font-semibold"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              {btn.active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400"
                />
              )}
              <Icon className="w-5 h-5" />
              <span className="text-[11px] leading-none whitespace-nowrap">{btn.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
