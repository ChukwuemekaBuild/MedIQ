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
    | "explore"
    | "tutor"
    | "textbooks"
    | "anatomy"
    | "lab"
    | "imaging"
    | "quiz"
    | "generator"
    | "flashcards"
    | "challenges"
    | "ml"
    | "analytics"
    | "planner"
    | "notes"
    | "groups"
    | "uploads"
    | "community"
    | "clinical"
    | "admin";
}

export interface NavSection {
  id: "learn" | "practise" | "improve";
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
    description: "Start here & pick a goal",
    pillar: "home",
    iconName: "home",
  },
  {
    id: "student-dashboard",
    label: "My Dashboard",
    shortLabel: "Dashboard",
    description: "Progress, streak & quick actions",
    pillar: "home",
    iconName: "dashboard",
  },
  {
    id: "course-library",
    label: "Digital Library",
    shortLabel: "Library",
    description: "Official courses, library files & English bank",
    pillar: "learn",
    iconName: "courses",
  },
  {
    id: "my-uploads",
    label: "My Uploads",
    shortLabel: "Uploads",
    description: "Private temporary docs & AI study tools",
    pillar: "learn",
    iconName: "uploads",
  },
  {
    id: "community",
    label: "MedIQ Community",
    shortLabel: "Community",
    description: "Discussions, course groups & messages",
    pillar: "learn",
    iconName: "community",
  },
];

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "learn",
    title: "Learn",
    subtitle: "Understand concepts clearly",
    accentClass: "text-teal-600 dark:text-teal-400",
    items: [
      {
        id: "explore",
        label: "MedIQ Explore",
        shortLabel: "Explore",
        description: "Search notes & live academic web",
        pillar: "learn",
        iconName: "explore",
      },
      {
        id: "ai-tutor",
        label: "AI Tutor & Voice",
        shortLabel: "AI Tutor",
        description: "Ask questions & get guided help",
        pillar: "learn",
        iconName: "tutor",
      },
      {
        id: "textbooks",
        label: "AI Textbooks",
        shortLabel: "Textbooks",
        description: "Read & ask uploaded textbooks",
        pillar: "learn",
        iconName: "textbooks",
      },
      {
        id: "anatomy",
        label: "Anatomy Explorer",
        shortLabel: "Anatomy",
        description: "Interactive organs & quizzes",
        pillar: "learn",
        iconName: "anatomy",
      },
      {
        id: "virtual-lab",
        label: "Virtual Lab",
        shortLabel: "Lab",
        description: "Microscopy & kinetics simulator",
        pillar: "learn",
        iconName: "lab",
      },
      {
        id: "image-learning",
        label: "Image Learning",
        shortLabel: "Imaging",
        description: "Histology slides & image upload",
        pillar: "learn",
        iconName: "imaging",
      },
    ],
  },
  {
    id: "practise",
    title: "Practise",
    subtitle: "Test exam readiness",
    accentClass: "text-sky-600 dark:text-sky-400",
    items: [
      {
        id: "quiz-engine",
        label: "CBT & Quiz Engine",
        shortLabel: "CBT Quiz",
        description: "Timed exams & PDF reports",
        pillar: "practise",
        iconName: "quiz",
      },
      {
        id: "question-generator",
        label: "Question Generator",
        shortLabel: "Generate Qs",
        description: "Create 7 exam question types",
        pillar: "practise",
        iconName: "generator",
      },
      {
        id: "flashcards",
        label: "Smart Flashcards",
        shortLabel: "Flashcards",
        description: "Spaced repetition review decks",
        pillar: "practise",
        iconName: "flashcards",
      },
      {
        id: "challenges",
        label: "Challenge Arena",
        shortLabel: "Challenges",
        description: "Timed sprints & leaderboard",
        pillar: "practise",
        iconName: "challenges",
      },
      {
        id: "healthcare-ai",
        label: "Heart Disease ML",
        shortLabel: "ML Tool",
        description: "Educational risk predictor",
        pillar: "practise",
        iconName: "ml",
      },
    ],
  },
  {
    id: "improve",
    title: "Improve",
    subtitle: "Fix weak areas & stay consistent",
    accentClass: "text-emerald-600 dark:text-emerald-400",
    items: [
      {
        id: "analytics",
        label: "Weakness Analytics",
        shortLabel: "Analytics",
        description: "Spot weak topics & trends",
        pillar: "improve",
        iconName: "analytics",
      },
      {
        id: "study-planner",
        label: "Study Planner",
        shortLabel: "Planner",
        description: "Timetable & daily revision",
        pillar: "improve",
        iconName: "planner",
      },
      {
        id: "notes-resources",
        label: "Notes & Resources",
        shortLabel: "Notes",
        description: "Saved explanations & library",
        pillar: "improve",
        iconName: "notes",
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
  description: "Textbooks, review queue & settings",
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
