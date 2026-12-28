import React from "react";
import { BookOpen, ClipboardCheck, Home, LayoutDashboard, Menu } from "lucide-react";

interface MobileBottomNavProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  onOpenMenu: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
  onOpenMenu,
}) => {
  const isLearn = ["explore", "ai-tutor", "textbooks", "anatomy", "virtual-lab", "image-learning"].includes(currentTab);
  const isPractise = ["quiz-engine", "question-generator", "flashcards", "challenges", "healthcare-ai"].includes(currentTab);

  const items = [
    { id: "landing", label: "Home", active: currentTab === "landing", icon: Home },
    { id: "explore", label: "Learn", active: isLearn, icon: BookOpen },
    { id: "quiz-engine", label: "Practise", active: isPractise, icon: ClipboardCheck },
    { id: "student-dashboard", label: "Dashboard", active: currentTab === "student-dashboard", icon: LayoutDashboard },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div className="grid grid-cols-5 h-15 items-center">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectTab(item.id);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
                item.active
                  ? "text-teal-600 dark:text-teal-400 font-semibold"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] leading-none">{item.label}</span>
            </button>
          );
        })}

        <button
          onClick={onOpenMenu}
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          aria-label="Open full workspace menu"
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] leading-none">More</span>
        </button>
      </div>
    </nav>
  );
};
