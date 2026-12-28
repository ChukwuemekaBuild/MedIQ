import React from "react";
import {
  Activity,
  Award,
  BookOpen,
  Brain,
  Calendar,
  ClipboardCheck,
  FileText,
  FlaskConical,
  GraduationCap,
  Home,
  LayoutDashboard,
  LineChart,
  Microscope,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  X,
  ScanSearch,
  Layers,
  Cloud,
  Upload,
  MessageSquare,
} from "lucide-react";
import { ADMIN_ITEM, HOME_ITEMS, NAV_SECTIONS, NavItem } from "../data/navigation";

export function renderNavIcon(iconName: NavItem["iconName"], className = "w-4 h-4") {
  switch (iconName) {
    case "home":
      return <Home className={className} />;
    case "dashboard":
      return <LayoutDashboard className={className} />;
    case "courses":
      return <GraduationCap className={className} />;
    case "explore":
      return <Search className={className} />;
    case "tutor":
      return <Brain className={className} />;
    case "textbooks":
      return <BookOpen className={className} />;
    case "anatomy":
      return <Activity className={className} />;
    case "lab":
      return <FlaskConical className={className} />;
    case "imaging":
      return <ScanSearch className={className} />;
    case "quiz":
      return <ClipboardCheck className={className} />;
    case "generator":
      return <Sparkles className={className} />;
    case "flashcards":
      return <Layers className={className} />;
    case "challenges":
      return <Award className={className} />;
    case "ml":
      return <Microscope className={className} />;
    case "analytics":
      return <LineChart className={className} />;
    case "planner":
      return <Calendar className={className} />;
    case "notes":
      return <FileText className={className} />;
    case "groups":
      return <Users className={className} />;
    case "uploads":
      return <Upload className={className} />;
    case "community":
      return <MessageSquare className={className} />;
    case "clinical":
      return <Stethoscope className={className} />;
    case "admin":
      return <ShieldCheck className={className} />;
    default:
      return <BookOpen className={className} />;
  }
}

interface WorkspaceSidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  isSignedIn: boolean;
  isAdmin: boolean;
  isModerator?: boolean;
  onOpenAuth: () => void;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  currentTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  isSignedIn,
  isAdmin,
  isModerator = false,
  onOpenAuth,
}) => {
  const go = (id: string) => {
    onSelectTab(id);
    onCloseMobile();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderItem = (item: NavItem, compact: boolean) => {
    const active = currentTab === item.id;
    return (
      <button
        key={item.id}
        onClick={() => go(item.id)}
        title={compact ? `${item.label} — ${item.description}` : item.description}
        className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
          active
            ? "bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold shadow-2xs"
            : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100"
        } ${compact ? "justify-center px-2" : ""}`}
      >
        <span className={`shrink-0 ${active ? "text-teal-600 dark:text-teal-400" : ""}`}>
          {renderNavIcon(item.iconName, "w-[18px] h-[18px]")}
        </span>
        {!compact && <span className="text-[13px] truncate">{item.label}</span>}
      </button>
    );
  };

  const content = (compact: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Top drawer header (mobile only) or collapse toggle (desktop) */}
      <div
        className={`flex items-center px-3 h-12 border-b border-slate-100 dark:border-slate-800/80 shrink-0 ${
          compact ? "justify-center" : "justify-between"
        }`}
      >
        {!compact && (
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
            Workspace Menu
          </span>
        )}
        {isMobileDrawer ? (
          <button
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          >
            {compact ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Scrollable Navigation Groups */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5 no-scrollbar">
        <div className="space-y-0.5">{HOME_ITEMS.map((item) => renderItem(item, compact))}</div>

        {NAV_SECTIONS.map((section) => (
          <div key={section.id} className="space-y-1">
            {!compact ? (
              <div className="px-3 pb-0.5 flex items-center justify-between">
                <span className={`text-[11px] font-bold uppercase tracking-wider ${section.accentClass}`}>
                  {section.title}
                </span>
              </div>
            ) : (
              <div className="border-t border-slate-100 dark:border-slate-800 mx-2 my-2" />
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => renderItem(item, compact))}
            </div>
          </div>
        ))}

        {(isAdmin || isModerator) && (
          <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
            {!compact && (
              <span className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Manage
              </span>
            )}
            {renderItem(
              isAdmin
                ? ADMIN_ITEM
                : { ...ADMIN_ITEM, label: "Moderation", shortLabel: "Mod", description: "Moderate discussions & reports" },
              compact
            )}
          </div>
        )}
      </div>

      {/* Bottom Sync / Sign-In Card */}
      <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 shrink-0">
        {isSignedIn ? (
          <div
            className={`flex items-center gap-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 px-3 py-2 ${
              compact ? "justify-center px-2" : ""
            }`}
            title="Cloud sync enabled with Google"
          >
            <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            {!compact && (
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 leading-tight">
                  Cloud Sync Active
                </p>
                <p className="text-[10px] text-emerald-700/70 dark:text-emerald-400/70 truncate">
                  Progress saved automatically
                </p>
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={() => {
              onCloseMobile();
              onOpenAuth();
            }}
            className={`w-full rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-teal-50 dark:hover:bg-teal-950/40 border border-slate-200 dark:border-slate-700 hover:border-teal-300 dark:hover:border-teal-700 text-left transition-colors ${
              compact ? "p-2 flex items-center justify-center" : "p-3 space-y-1"
            }`}
            title="Sign in with Google to save progress across devices"
          >
            {compact ? (
              <Cloud className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            ) : (
              <>
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  Save Your Progress
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Sign in with Google to sync notes, flashcards & quiz scores.
                </p>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden lg:block sticky top-16 h-[calc(100vh-4rem)] shrink-0 transition-[width] duration-200 no-print ${
          collapsed ? "w-[68px]" : "w-60"
        }`}
      >
        {content(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10">
            {content(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
