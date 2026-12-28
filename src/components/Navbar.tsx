import React, { useEffect, useRef, useState } from "react";
import { MediqLogo } from "./MediqLogo";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import { UserProfile } from "../types";
import {
  LayoutDashboard,
  Search,
  Bell,
  Sun,
  Moon,
  User,
  LogOut,
  ChevronDown,
  WifiOff,
  Menu,
  ShieldCheck,
} from "lucide-react";

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenSearch: () => void;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
  onOpenMobileMenu: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  isOnline: boolean;
  unreadNotificationsCount: number;
  isAdmin?: boolean;
  isModerator?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  onSelectTab,
  user,
  onOpenAuth,
  onLogout,
  onOpenSearch,
  onOpenNotifications,
  onOpenProfile,
  onOpenMobileMenu,
  darkMode,
  onToggleDarkMode,
  isOnline,
  unreadNotificationsCount,
  isAdmin = false,
  isModerator = false,
}) => {
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [userDropdownOpen]);

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <header className="sticky top-0 z-40 h-14 sm:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shrink-0 no-print">
      <div className="h-full px-2 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-4">
        {/* Left: Mobile Menu + Brand */}
        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 min-w-0">
          <button
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 sm:p-2 sm:-ml-1.5 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              onSelectTab("landing");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="hover:opacity-90 transition-opacity focus:outline-hidden text-left shrink-0"
          >
            <MediqLogo size="sm" showTagline={true} />
          </button>
        </div>

        {/* Center: Friendly Global Search Trigger */}
        <button
          onClick={onOpenSearch}
          className="hidden sm:flex items-center justify-between gap-3 w-full max-w-sm h-10 px-3.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/70 text-slate-500 dark:text-slate-400 text-xs transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-4 h-4 shrink-0 text-slate-400" />
            <span className="truncate">Search subjects, topics, quizzes, or AI tools...</span>
          </span>
          <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-400 shrink-0">
            Ctrl K
          </kbd>
        </button>

        {/* Right: Utilities & Clear Account Control */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {!isOnline && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
              <WifiOff className="w-3.5 h-3.5" /> Offline
            </span>
          )}

          {/* Mobile Search Icon */}
          <button
            onClick={onOpenSearch}
            className="sm:hidden p-1.5 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Search"
          >
            <Search className="w-[18px] h-[18px]" />
          </button>

          {/* Persistent WhatsApp Channel Button */}
          <WhatsAppChannelButton variant="navbar" />

          {/* Notifications */}
          <button
            onClick={onOpenNotifications}
            className="p-1.5 sm:p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-[18px] h-[18px]" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute top-1 right-1 sm:top-1.5 sm:right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
            )}
          </button>

          {/* Theme Toggle */}
          <button
            onClick={onToggleDarkMode}
            className="p-1.5 sm:p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          >
            {darkMode ? <Sun className="w-[18px] h-[18px] text-amber-400" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>

          {/* Honest Auth State: Sign In button vs User Dropdown */}
          {user ? (
            <div ref={dropdownRef} className="relative pl-1 sm:pl-2 ml-0.5 sm:ml-1 border-l border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setUserDropdownOpen((v) => !v)}
                className="flex items-center gap-1.5 sm:gap-2 py-1 px-1 sm:px-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-teal-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
                    {getInitials(user.fullName)}
                  </div>
                )}
                <span className="hidden md:inline text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[120px] truncate">
                  {user.fullName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>

              {userDropdownOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-1.5 z-50 text-xs">
                  <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 mb-1">
                    <p className="font-bold text-slate-900 dark:text-white truncate">{user.fullName}</p>
                    <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                  </div>
                  <button
                    onClick={() => {
                      setUserDropdownOpen(false);
                      onOpenProfile();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <User className="w-4 h-4 text-slate-400" /> Profile & Preferences
                  </button>
                  <button
                    onClick={() => {
                      setUserDropdownOpen(false);
                      onSelectTab("student-dashboard");
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 font-medium"
                  >
                    <LayoutDashboard className="w-4 h-4 text-slate-400" /> My Dashboard
                  </button>
                  {(isAdmin || isModerator) && (
                    <button
                      onClick={() => {
                        setUserDropdownOpen(false);
                        onSelectTab("admin-portal");
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 text-slate-700 dark:text-slate-200 font-medium"
                    >
                      <ShieldCheck className="w-4 h-4 text-teal-600" /> {isAdmin ? "Admin Portal" : "Moderation Portal"}
                    </button>
                  )}
                  <div className="border-t border-slate-100 dark:border-slate-800 my-1" />
                  <button
                    onClick={() => {
                      setUserDropdownOpen(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 font-semibold"
                  >
                    <LogOut className="w-4 h-4" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="ml-0.5 sm:ml-1 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs whitespace-nowrap shrink-0 transition-colors shadow-xs"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
