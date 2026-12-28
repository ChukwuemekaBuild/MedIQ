import React from "react";
import {
  ShieldCheck,
  Stethoscope,
  Activity,
  FileText,
  AlertTriangle,
  BookOpen,
  Microscope,
  Sparkles,
  Search,
  ExternalLink,
} from "lucide-react";

interface PractitionerDashboardProps {
  onOpenMlTools: () => void;
  onOpenAiAssistant: () => void;
  onOpenLibrary?: () => void;
}

export const PractitionerDashboard: React.FC<PractitionerDashboardProps> = ({
  onOpenMlTools,
  onOpenAiAssistant,
  onOpenLibrary,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-teal-950 via-slate-900 to-slate-900 text-white shadow-xl space-y-3">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-teal-800/80 text-teal-300 text-xs font-semibold flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Clinical Practitioner & Research Hub
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Clinical Knowledge & AI Analytics Portal
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Access advanced clinical education resources, healthcare analytics models, and verified reference literature.
          </p>
        </div>

        {/* SAFETY MANDATE NOTICE */}
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-3 shadow-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-amber-950 dark:text-amber-100">
              Clinical Decision-Making Separation Directive
            </h4>
            <p className="leading-relaxed">
              MEDIQ educational AI models and healthcare predictive algorithms are provided strictly for clinical education, academic research, and self-assessment. They do NOT constitute diagnostic decision support tools or patient care recommendations.
            </p>
          </div>
        </div>

        {/* 6 CLINICAL MODULE CARDS */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Module 1: Educational AI & ML Models */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 hover:border-teal-500/50 transition-all">
            <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 w-fit">
              <Activity className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Healthcare AI / ML Tools
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Explore trained machine learning models including the KNN Heart Disease Risk Classifier with model transparency metrics (ROC-AUC, Confusion Matrix).
            </p>
            <button
              onClick={onOpenMlTools}
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
            >
              <span>Explore ML Tools</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Module 2: Clinical Case Education */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 hover:border-teal-500/50 transition-all">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 w-fit">
              <Stethoscope className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Clinical Case Education
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Review complex clinical cases in Hematology, Clinical Chemistry, Microscopic Urinalysis, and Bacterial Pathogenesis with step-by-step differential diagnostics.
            </p>
            <button
              onClick={onOpenAiAssistant}
              className="px-4 py-2 rounded-lg bg-slate-800 dark:bg-slate-800 text-teal-300 font-semibold text-xs hover:bg-slate-700 transition-colors flex items-center gap-1.5"
            >
              <span>Request Case Analysis</span>
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Module 3: Verified Reference Resources */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 hover:border-teal-500/50 transition-all">
            <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 w-fit">
              <BookOpen className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Research & Literature Library
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Browse textbook references (Tietz Clinical Chemistry, Rodak's Hematology, Bailey & Scott's Microbiology) with textbook chapter citations.
            </p>
            {onOpenLibrary ? (
              <button
                onClick={onOpenLibrary}
                className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
              >
                <span>Open Research Library</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="inline-block text-[11px] font-semibold text-teal-600 dark:text-teal-400">
                100% Peer-Reviewed Sources
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
