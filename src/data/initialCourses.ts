import { AcademicCourse } from "../types";

export const ACADEMIC_CATEGORIES = [
  "Secondary School",
  "JAMB Preparation",
  "University",
  "Other Academic Preparation",
] as const;

export const ACADEMIC_LEVELS = [
  "100 Level",
  "200 Level",
  "300 Level",
  "400 Level",
  "500 Level",
  "Secondary School",
  "JAMB UTME",
  "Other",
] as const;

export const SEMESTERS = [
  "First Semester",
  "Second Semester",
  "Full Session",
] as const;

export const ENGLISH_TOPICS = [
  "Comprehension",
  "Lexis and Structure",
  "Grammar",
  "Vocabulary",
  "Sentence Interpretation",
  "Oral English",
  "Synonyms and Antonyms",
  "Register and Idioms",
] as const;

export const MATERIAL_TYPES = [
  { value: "pdf", label: "PDF Document" },
  { value: "docx", label: "Word Document (.docx)" },
  { value: "pptx", label: "Presentation (.pptx)" },
  { value: "image", label: "Image / Diagram" },
  { value: "outline", label: "Course Outline" },
  { value: "notes", label: "Lecture Notes" },
  { value: "video", label: "Video Reference" },
  { value: "other", label: "Other Resource" },
] as const;

/**
 * Starter 100 Level course catalogue used ONLY for explicit one-time database seeding
 * by administrators. Course codes are fully dynamic in Firestore and are NOT restricted
 * to this list.
 */
export function buildStarterCourses(adminUid: string): AcademicCourse[] {
  const now = new Date().toISOString();
  return [
    {
      id: "course_bio101",
      code: "BIO101",
      title: "Biology",
      description:
        "Introductory general biology covering cell structure, genetics, diversity of living organisms, ecology, and foundational physiology.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "Cell Structure & Organization",
        "Biological Molecules",
        "Genetics & Heredity",
        "Ecology & Ecosystems",
        "Classification of Living Organisms",
        "Plant & Animal Physiology",
      ],
      outlineSummary:
        "Core 100 Level biology foundation spanning cellular organization, energy transformation, Mendelian genetics, biodiversity, and ecological systems.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "course_che101",
      code: "CHE101",
      title: "Chemistry",
      description:
        "Fundamental general chemistry including atomic theory, chemical bonding, stoichiometry, states of matter, equilibrium, and acid-base concepts.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "Atomic Structure & Periodicity",
        "Chemical Bonding & Molecular Geometry",
        "Stoichiometry & Mole Concept",
        "Gases, Liquids & Solutions",
        "Chemical Equilibrium & Acids/Bases",
        "Thermochemistry & Redox Reactions",
      ],
      outlineSummary:
        "Foundational 100 Level chemistry preparing learners across quantitative stoichiometry, bonding models, equilibrium laws, and electrochemistry.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "course_mth101",
      code: "MTH101",
      title: "Mathematics",
      description:
        "Elementary algebra, trigonometry, set theory, sequences and series, complex numbers, and introductory calculus.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "Set Theory & Real Numbers",
        "Sequences, Series & Induction",
        "Quadratic Equations & Polynomials",
        "Complex Numbers",
        "Trigonometry & Circular Functions",
        "Introductory Calculus",
      ],
      outlineSummary:
        "Essential 100 Level mathematical foundations covering algebraic structures, trigonometry, binomial theorem, and fundamental differentiation.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "course_gst111",
      code: "GST111",
      title: "General Studies",
      description:
        "Communication skills, study habits, library usage, logical reasoning, writing clarity, and academic integrity.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "Communication & Study Skills",
        "Essay & Technical Writing",
        "Library & Research Methods",
        "Critical Thinking & Logic",
        "Academic Integrity & Referencing",
        "Listening & Reading Comprehension",
      ],
      outlineSummary:
        "University-wide general studies module building effective communication, critical reasoning, structured writing, and academic research competence.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "course_phy101",
      code: "PHY101",
      title: "Physics",
      description:
        "Classical mechanics, units and dimensions, kinematics, Newton's laws, work and energy, oscillations, and thermal physics.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "Units, Dimensions & Vectors",
        "Kinematics & Projectile Motion",
        "Newton's Laws & Dynamics",
        "Work, Energy & Momentum",
        "Circular Motion & Gravitation",
        "Heat, Temperature & Waves",
      ],
      outlineSummary:
        "Core 100 Level physics exploring space and time measurements, vector mechanics, conservation principles, simple harmonic motion, and heat transfer.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "course_cos101",
      code: "COS101",
      title: "Computer Studies",
      description:
        "Introduction to computing systems, hardware and software fundamentals, binary logic, algorithms, networking, and digital literacy.",
      academicLevel: "100 Level",
      semester: "First Semester",
      category: "University",
      topics: [
        "History & Generations of Computers",
        "Computer Hardware & Architecture",
        "Operating Systems & Software",
        "Number Systems & Binary Logic",
        "Algorithms & Problem Solving",
        "Networking, Internet & Cybersecurity",
      ],
      outlineSummary:
        "Broad 100 Level computing literacy covering hardware organization, binary representation, software ecosystems, algorithmic thinking, and online safety.",
      isActive: true,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    },
  ];
}
