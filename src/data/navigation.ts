export interface NavItem {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  pillar: "home" | "learn" | "practise" | "improve" | "admin";
  iconName:
    | "home"
    | "dashboard"
    | "courses"
    | "past"
    | "explore"
    | "tutor"
    | "quiz"
    | "generator"
    | "flashcards"
    | "challenges"
    | "analytics"
    | "planner"
    | "notes"
    | "groups"
    | "community"
    | "clinical"
    | "admin";
}

export interface NavSection {
  id: "practise" | "learn" | "improve";
  title: string;
  subtitle: string;
  accentClass: string;
  items: NavItem[];
}

export const HOME_ITEMS: NavItem[] = [
  {
    id: "landing",
    label: "Home",
    shortLabel: "Home",
    description: "MedIQ overview & pathways",
    pillar: "home",
    iconName: "home",
  },
  {
    id: "student-dashboard",
    label: "My Dashboard",
    shortLabel: "Dashboard",
    description: "9-tool exam preparation hub",
    pillar: "home",
    iconName: "dashboard",
  },
  {
    id: "quiz-engine",
    label: "CBT Examination Centre",
    shortLabel: "CBT Exam",
    description: "Timed CBT simulations & PDF reports",
    pillar: "practise",
    iconName: "quiz",
  },
  {
    id: "past-questions",
    label: "Past Questions",
    shortLabel: "Past Qs",
    description: "Previous papers by pathway, course & year",
    pillar: "practise",
    iconName: "past",
  },
];

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "practise",
    title: "Examinations",
    subtitle: "CBT & question banks",
    accentClass: "text-teal-600 dark:text-teal-400",
    items: [
      {
        id: "course-library",
        label: "Course Question Banks",
        shortLabel: "Courses",
        description: "Course codes, banks & Digital Library",
        pillar: "practise",
        iconName: "courses",
      },
      {
        id: "challenges",
        label: "Challenge Arena",
        shortLabel: "Arena",
        description: "Timed sprints & leaderboards",
        pillar: "practise",
        iconName: "challenges",
      },
      {
        id: "question-generator",
        label: "Question Generator",
        shortLabel: "Generate Qs",
        description: "Create custom practice sets",
        pillar: "practise",
        iconName: "generator",
      },
    ],
  },
  {
    id: "learn",
    title: "Study & Improve",
    subtitle: "Revision, analytics & guidance",
    accentClass: "text-sky-600 dark:text-sky-400",
    items: [
      {
        id: "flashcards",
        label: "Smart Flashcards",
        shortLabel: "Flashcards",
        description: "Spaced repetition review decks",
        pillar: "learn",
        iconName: "flashcards",
      },
      {
        id: "analytics",
        label: "Performance Analytics",
        shortLabel: "Analytics",
        description: "Scores, readiness & weak topics",
        pillar: "improve",
        iconName: "analytics",
      },
      {
        id: "study-planner",
        label: "Study Planner",
        shortLabel: "Planner",
        description: "Timetables, goals & streaks",
        pillar: "improve",
        iconName: "planner",
      },
      {
        id: "ai-tutor",
        label: "AI Tutor",
        shortLabel: "AI Tutor",
        description: "Step-by-step explanations & voice mode",
        pillar: "learn",
        iconName: "tutor",
      },
      {
        id: "explore",
        label: "MedIQ Explore",
        shortLabel: "Explore",
        description: "Search notes & academic web sources",
        pillar: "learn",
        iconName: "explore",
      },
      {
        id: "notes-resources",
        label: "Notes & Resources",
        shortLabel: "Notes",
        description: "Saved explanations & notes",
        pillar: "improve",
        iconName: "notes",
      },
    ],
  },
  {
    id: "improve",
    title: "Community & Support",
    subtitle: "Collaborate with peers",
    accentClass: "text-emerald-600 dark:text-emerald-400",
    items: [
      {
        id: "community",
        label: "Community",
        shortLabel: "Community",
        description: "Feed, chats, sessions & peer tutoring",
        pillar: "learn",
        iconName: "community",
      },
      {
        id: "study-groups",
        label: "Study Groups",
        shortLabel: "Groups",
        description: "Collaborate with classmates",
        pillar: "improve",
        iconName: "groups",
      },
      {
        id: "practitioner-dashboard",
        label: "Clinical Hub",
        shortLabel: "Clinical",
        description: "Practitioner quick workspace",
        pillar: "improve",
        iconName: "clinical",
      },
    ],
  },
];

export const ADMIN_ITEM: NavItem = {
  id: "admin-portal",
  label: "Admin Portal",
  shortLabel: "Admin",
  description: "Review queue, AI providers & platform settings",
  pillar: "admin",
  iconName: "admin",
};

export const ALL_NAV_ITEMS: NavItem[] = [
  ...HOME_ITEMS,
  ...NAV_SECTIONS.flatMap((s) => s.items),
  ADMIN_ITEM,
];

export function findNavItem(tabId: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => item.id === tabId);
}
