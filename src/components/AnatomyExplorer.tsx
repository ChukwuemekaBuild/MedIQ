import React, { useState } from "react";
import { CheckCircle2, XCircle, Eye, EyeOff } from "lucide-react";
import heartImg from "../assets/images/anatomy_cardiovascular_heart_1798199631092.jpg";
import lungsImg from "../assets/images/anatomy_respiratory_lungs_1798199632570.jpg";
import brainImg from "../assets/images/anatomy_nervous_brain_1798199633212.jpg";

interface OrganSystem {
  id: string;
  name: string;
  image?: string;
  overview: string;
  structures: { label: string; name: string; function: string; x?: number; y?: number }[];
  quiz: { prompt: string; options: string[]; answerIndex: number; explanation: string };
}

const SYSTEMS: OrganSystem[] = [
  {
    id: "cardiovascular",
    name: "Cardiovascular System",
    image: heartImg,
    overview:
      "Four-chambered muscular pump driving dual pulmonary and systemic circulation through one-way atrioventricular and semilunar valves.",
    structures: [
      { label: "RA", name: "Right Atrium", function: "Receives deoxygenated blood from the superior and inferior vena cava and coronary sinus.", x: 38, y: 44 },
      { label: "RV", name: "Right Ventricle", function: "Pumps deoxygenated blood through the pulmonary valve into the pulmonary trunk.", x: 47, y: 63 },
      { label: "LA", name: "Left Atrium", function: "Receives oxygenated blood returning from the lungs via four pulmonary veins.", x: 61, y: 41 },
      { label: "LV", name: "Left Ventricle", function: "Thickest myocardium; ejects oxygenated blood into the aorta for systemic perfusion.", x: 59, y: 58 },
      { label: "AO", name: "Aortic Arch", function: "Primary systemic artery distributing oxygenated blood via brachiocephalic, carotid, and subclavian branches.", x: 51, y: 22 },
    ],
    quiz: {
      prompt: "Which heart chamber possesses the thickest muscular wall to maintain systemic arterial pressure?",
      options: ["Right Atrium", "Right Ventricle", "Left Atrium", "Left Ventricle"],
      answerIndex: 3,
      explanation: "The left ventricle pumps against high systemic vascular resistance, requiring a much thicker myocardium than the right ventricle.",
    },
  },
  {
    id: "respiratory",
    name: "Respiratory System",
    image: lungsImg,
    overview:
      "Conducting airways warm, filter, and humidify inspired air before gas exchange occurs across the thin alveolar-capillary membrane.",
    structures: [
      { label: "TR", name: "Trachea", function: "C-shaped hyaline cartilage rings maintain airway patency while allowing esophageal expansion.", x: 50, y: 31 },
      { label: "BR", name: "Main Bronchi", function: "Right main bronchus is wider, shorter, and more vertical than the left (common aspiration site).", x: 44, y: 47 },
      { label: "AL", name: "Alveolar Sacs", function: "Site of O2/CO2 diffusion lined by Type I pneumocytes (exchange) and Type II (surfactant).", x: 33, y: 67 },
      { label: "LL", name: "Lung Lobes", function: "Right lung has three lobes (superior, middle, inferior); left lung has two lobes with a cardiac notch.", x: 66, y: 60 },
    ],
    quiz: {
      prompt: "Which cells secrete pulmonary surfactant to reduce alveolar surface tension?",
      options: ["Type I Pneumocytes", "Type II Pneumocytes", "Goblet Cells", "Alveolar Macrophages"],
      answerIndex: 1,
      explanation: "Type II pneumocytes synthesize and secrete surfactant, preventing alveolar collapse (atelectasis) during expiration.",
    },
  },
  {
    id: "nervous",
    name: "Nervous System",
    image: brainImg,
    overview:
      "Central processing network integrating sensory input, executive cognition, motor coordination, and autonomic homeostasis.",
    structures: [
      { label: "CC", name: "Corpus Callosum", function: "Major commissural white-matter tract connecting left and right cerebral hemispheres.", x: 46, y: 38 },
      { label: "TH", name: "Thalamus", function: "Primary sensory relay station directing afferent signals (except olfaction) to the cortex.", x: 50, y: 49 },
      { label: "CB", name: "Cerebellum", function: "Coordinates balance, posture, and fine motor execution; shows characteristic arbor vitae.", x: 70, y: 67 },
      { label: "BS", name: "Brainstem (Pons & Medulla)", function: "Regulates vital autonomic functions including respiration, heart rate, and blood pressure.", x: 52, y: 74 },
    ],
    quiz: {
      prompt: "Which structure serves as the primary relay center for nearly all sensory pathways reaching the cerebral cortex?",
      options: ["Corpus Callosum", "Cerebellum", "Thalamus", "Medulla Oblongata"],
      answerIndex: 2,
      explanation: "The thalamus relays visual, auditory, somatosensory, and gustatory impulses to appropriate cortical regions.",
    },
  },
  {
    id: "skeletal",
    name: "Skeletal System",
    overview: "Axial (skull, vertebral column, thoracic cage) and appendicular skeleton providing structural support, hematopoiesis in red marrow, and mineral storage.",
    structures: [
      { label: "AX", name: "Axial Skeleton", function: "80 bones protecting the brain, spinal cord, heart, and lungs." },
      { label: "AP", name: "Appendicular Skeleton", function: "126 bones forming the limbs and shoulder/pelvic girdles for locomotion." },
      { label: "BM", name: "Red Bone Marrow", function: "Primary adult site of hematopoiesis inside flat bones and proximal epiphyses." },
    ],
    quiz: {
      prompt: "Which cell type is primarily responsible for bone resorption during remodeling?",
      options: ["Osteoblast", "Osteocyte", "Osteoclast", "Chondroblast"],
      answerIndex: 2,
      explanation: "Osteoclasts are multinucleated cells derived from monocyte lineage that resorb mineralized bone matrix.",
    },
  },
  {
    id: "muscular",
    name: "Muscular System",
    overview: "Skeletal (voluntary, striated), cardiac (involuntary, striated, intercalated discs), and smooth muscle (involuntary, non-striated) tissues.",
    structures: [
      { label: "SK", name: "Sarcomere", function: "Functional contractile unit between two Z-discs containing actin thin and myosin thick filaments." },
      { label: "NMJ", name: "Neuromuscular Junction", function: "Acetylcholine release triggers depolarization across the sarcolemma and Ca2+ release from SR." },
      { label: "CM", name: "Intercalated Discs", function: "Gap junctions and desmosomes enabling synchronized electrical conduction in cardiac muscle." },
    ],
    quiz: {
      prompt: "Which ion binds directly to troponin C to initiate skeletal muscle cross-bridge cycling?",
      options: ["Sodium (Na+)", "Potassium (K+)", "Calcium (Ca2+)", "Magnesium (Mg2+)"],
      answerIndex: 2,
      explanation: "Calcium binding to troponin C shifts tropomyosin, exposing myosin-binding sites on actin filaments.",
    },
  },
  {
    id: "digestive",
    name: "Digestive System",
    overview: "Gastrointestinal tract and accessory organs (liver, gallbladder, pancreas) responsible for mechanical/chemical digestion, absorption, and metabolism.",
    structures: [
      { label: "LI", name: "Liver & Portal Triad", function: "Processes portal blood nutrients, synthesizes bile, albumin, and clotting factors." },
      { label: "SI", name: "Small Intestine", function: "Duodenum, jejunum, and ileum maximize absorptive surface area via villi and microvilli." },
      { label: "PA", name: "Pancreas", function: "Exocrine acini release digestive enzymes; endocrine islets secrete insulin and glucagon." },
    ],
    quiz: {
      prompt: "Which region of the small intestine is the primary site for iron absorption?",
      options: ["Duodenum", "Distal Ileum", "Cecum", "Descending Colon"],
      answerIndex: 0,
      explanation: "Dietary iron is predominantly absorbed in the duodenum and proximal jejunum via DMT1 transporters.",
    },
  },
  {
    id: "urinary",
    name: "Urinary System",
    overview: "Kidneys filter plasma across roughly one million nephrons per kidney to maintain fluid, electrolyte, acid-base balance, and waste excretion.",
    structures: [
      { label: "GL", name: "Glomerulus", function: "Fenestrated capillary tuft performing size- and charge-selective ultrafiltration." },
      { label: "PT", name: "Proximal Convoluted Tubule", function: "Reabsorbs ~65% of filtered Na+/water and nearly 100% of glucose and amino acids." },
      { label: "CD", name: "Collecting Duct", function: "Final site of urine concentration regulated by ADH (vasopressin) and aldosterone." },
    ],
    quiz: {
      prompt: "Which hormone increases water permeability of the renal collecting duct via aquaporin-2 insertion?",
      options: ["Aldosterone", "ADH (Vasopressin)", "Renin", "ANP"],
      answerIndex: 1,
      explanation: "Antidiuretic hormone acts on V2 receptors in principal cells to insert aquaporin-2 channels.",
    },
  },
  {
    id: "reproductive",
    name: "Reproductive System",
    overview: "Gametogenesis, endocrine regulation via the hypothalamic-pituitary-gonadal axis, and embryonic support structures.",
    structures: [
      { label: "HPG", name: "HPG Axis", function: "Pulsatile GnRH drives LH and FSH release to regulate gonadal steroidogenesis." },
      { label: "OV", name: "Ovarian Follicles", function: "Develop under FSH stimulation; LH surge triggers ovulation and corpus luteum formation." },
      { label: "ST", name: "Seminiferous Tubules", function: "Site of spermatogenesis supported by Sertoli cells (blood-testis barrier)." },
    ],
    quiz: {
      prompt: "Which gonadotropin surge directly triggers ovulation in the menstrual cycle?",
      options: ["FSH surge", "LH surge", "Progesterone surge", "Prolactin surge"],
      answerIndex: 1,
      explanation: "Sustained peak estradiol levels trigger positive feedback and an acute LH surge inducing ovulation.",
    },
  },
];

export const AnatomyExplorer: React.FC = () => {
  const [selectedId, setSelectedId] = useState(SYSTEMS[0].id);
  const [activePin, setActivePin] = useState(0);
  const [showPins, setShowPins] = useState(true);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);

  const system = SYSTEMS.find((s) => s.id === selectedId) || SYSTEMS[0];
  const currentStructure = system.structures[activePin] || system.structures[0];

  const handleSelectSystem = (id: string) => {
    setSelectedId(id);
    setActivePin(0);
    setSelectedAnswer(null);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
          Learn · Interactive 2D Anatomical Atlas & Identification Quizzes
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Anatomy Explorer
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Inspect labelled anatomical plates across 8 human organ systems, review organ functions, and test identification recall.
        </p>
      </div>

      {/* System Selector */}
      <div className="flex flex-wrap gap-2 text-xs">
        {SYSTEMS.map((s) => (
          <button
            key={s.id}
            onClick={() => handleSelectSystem(s.id)}
            className={`px-3.5 py-2 rounded-lg font-medium transition-colors whitespace-nowrap ${
              s.id === selectedId
                ? "bg-teal-600 text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-teal-500"
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Atlas Stage */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {system.image ? (
            <div className="relative bg-slate-900">
              <img
                src={system.image}
                alt={`${system.name} anatomical illustration`}
                referrerPolicy="no-referrer"
                className="w-full h-auto object-cover"
              />
              {showPins &&
                system.structures.map((st, idx) =>
                  st.x !== undefined && st.y !== undefined ? (
                    <button
                      key={st.label}
                      onClick={() => setActivePin(idx)}
                      style={{ left: `${st.x}%`, top: `${st.y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-full text-[11px] font-mono font-bold transition-transform hover:scale-110 border ${
                        activePin === idx
                          ? "bg-teal-500 text-white border-white shadow-lg scale-110"
                          : "bg-slate-900/85 text-teal-200 border-teal-400"
                      }`}
                    >
                      {st.label}
                    </button>
                  ) : null
                )}
              <button
                onClick={() => setShowPins((v) => !v)}
                className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-slate-900/85 text-white text-[11px] font-medium flex items-center gap-1.5 border border-slate-700"
              >
                {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPins ? "Hide Markers" : "Show Markers"}
              </button>
            </div>
          ) : (
            <div className="p-8 space-y-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{system.name}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{system.overview}</p>
              <div className="grid grid-cols-1 gap-3 pt-2">
                {system.structures.map((st, idx) => (
                  <button
                    key={st.label}
                    onClick={() => setActivePin(idx)}
                    className={`text-left p-4 rounded-lg border transition-colors ${
                      activePin === idx
                        ? "bg-teal-50/70 dark:bg-teal-950/40 border-teal-500"
                        : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    <div className="font-semibold text-sm text-slate-900 dark:text-white">
                      <span className="font-mono text-teal-600 dark:text-teal-400 mr-2">{st.label}</span>
                      {st.name}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{st.function}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Detail + Quiz Deck */}
        <aside className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{system.name}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{system.overview}</p>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {system.structures.map((st, idx) => (
                  <button
                    key={st.label}
                    onClick={() => setActivePin(idx)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold ${
                      activePin === idx
                        ? "bg-teal-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              {currentStructure && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {currentStructure.name}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {currentStructure.function}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Identification Quiz */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Quick Identification Check
            </h3>
            <p className="text-slate-700 dark:text-slate-200 font-medium leading-relaxed">
              {system.quiz.prompt}
            </p>
            <div className="space-y-2">
              {system.quiz.options.map((opt, idx) => {
                const picked = selectedAnswer === idx;
                const isCorrect = idx === system.quiz.answerIndex;
                return (
                  <button
                    key={opt}
                    onClick={() => setSelectedAnswer(idx)}
                    className={`w-full text-left px-3 py-2.5 rounded-lg border flex items-center justify-between transition-colors ${
                      selectedAnswer !== null
                        ? isCorrect
                          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200"
                          : picked
                          ? "bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200"
                          : "border-slate-200 dark:border-slate-800 text-slate-500"
                        : "border-slate-200 dark:border-slate-700 hover:border-teal-500"
                    }`}
                  >
                    <span>{opt}</span>
                    {selectedAnswer !== null && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                    {selectedAnswer !== null && picked && !isCorrect && <XCircle className="w-4 h-4 text-rose-600" />}
                  </button>
                );
              })}
            </div>
            {selectedAnswer !== null && (
              <p className="text-slate-600 dark:text-slate-300 pt-1">{system.quiz.explanation}</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
