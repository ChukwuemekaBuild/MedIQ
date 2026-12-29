import React, { useState } from "react";
import { MediqLogo } from "./MediqLogo";
import { ShieldCheck, AlertTriangle, X } from "lucide-react";

interface FooterProps {
  onSelectTab?: (tab: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ onSelectTab }) => {
  const [modalType, setModalType] = useState<"privacy" | "terms" | "contact" | "disclaimer" | null>(null);

  const navClick = (tab: string) => (e: React.MouseEvent) => {
    if (onSelectTab) {
      e.preventDefault();
      onSelectTab(tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <footer className="bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-10 pb-8 px-4 sm:px-6 lg:px-8 shrink-0 transition-colors">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
        {/* Col 1: Brand & Description */}
        <div className="md:col-span-1 space-y-3">
          <MediqLogo size="md" showTagline={true} />
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Your intelligent examination preparation and academic learning platform for JAMB/UTME and University students across all disciplines.
          </p>
          <div className="pt-1">
            <a
              href="https://whatsapp.com/channel/0029VbEejUgIHphBa4BuZT2q"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shadow-xs"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Join WhatsApp Channel
            </a>
          </div>
        </div>

        {/* Col 2: Core Platform Navigation */}
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Examination &amp; Study Tools
          </h4>
          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium">
            <li><a href="#quiz-engine" onClick={navClick("quiz-engine")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">CBT Examination Centre</a></li>
            <li><a href="#past-questions" onClick={navClick("past-questions")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Past Questions</a></li>
            <li><a href="#course-library" onClick={navClick("course-library")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Course Question Banks</a></li>
            <li><a href="#challenges" onClick={navClick("challenges")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Challenge Arena</a></li>
            <li><a href="#flashcards" onClick={navClick("flashcards")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Smart Flashcards</a></li>
          </ul>
        </div>

        {/* Col 3: Target Audience */}
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Academic Pathways
          </h4>
          <p className="text-xs text-teal-700 dark:text-teal-400 font-bold">
            Built for students across disciplines
          </p>
          <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <li>• JAMB / UTME Candidates</li>
            <li>• University Students (All Faculties)</li>
            <li>• Medical &amp; Health Science Students</li>
            <li>• Educators &amp; Researchers</li>
          </ul>
        </div>

        {/* Col 4: Vision & Legal */}
        <div className="space-y-3">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Core Vision
          </h4>
          <p className="text-xs italic text-teal-600 dark:text-teal-400 font-semibold">
            &quot;Prepare Smarter • Practise Confidently • Excel in Your Examinations&quot;
          </p>
          <div className="pt-2 flex flex-wrap gap-2 text-xs font-medium">
            <button
              onClick={() => setModalType("privacy")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Privacy Policy
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              onClick={() => setModalType("terms")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Terms of Service
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              onClick={() => setModalType("disclaimer")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Medical Disclaimer
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              onClick={() => setModalType("contact")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Contact
            </button>
          </div>
        </div>
      </div>

      {/* Safety Banner */}
      <div className="max-w-7xl mx-auto mb-6 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <p>
          <strong className="text-slate-700 dark:text-slate-200 font-semibold">Educational Safety Notice:</strong> MedIQ is an independent academic learning and CBT examination preparation platform. Study materials, practice questions, and AI tutoring outputs are for educational purposes only and do not constitute official exam board endorsements or clinical diagnoses.
        </p>
      </div>

      {/* Bottom Bar */}
      <div className="max-w-7xl mx-auto pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
        <div className="flex flex-wrap items-center gap-3">
          <span><strong className="text-slate-800 dark:text-slate-200">MEDIQ</strong> Academic Platform</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span>JAMB/UTME &amp; University Preparation</span>
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium shrink-0">
          Developed by <span className="text-slate-900 dark:text-slate-100 font-bold">Chukwuemeka Victor</span>
        </div>
      </div>

      {/* Policy Modal */}
      {modalType && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 text-slate-900 dark:text-slate-200 relative shadow-2xl">
            <button
              onClick={() => setModalType(null)}
              aria-label="Close modal"
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>

            {modalType === "privacy" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <ShieldCheck className="w-5 h-5 text-teal-600 dark:text-teal-400" /> Privacy Policy
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  MedIQ prioritizes data protection. We do not sell or expose personal user data. Student notes, assessment records, and study progress are stored securely and never shared with unauthorized third parties.
                </p>
              </div>
            )}

            {modalType === "terms" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Terms of Service</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  By using MedIQ, you agree that the platform is designed for academic study, CBT simulation, self-assessment, and educational revision across JAMB/UTME and University courses.
                </p>
              </div>
            )}

            {modalType === "disclaimer" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-amber-600 dark:text-amber-400 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" /> Medical Disclaimer
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Content in medical or health-science subjects on MedIQ is strictly for academic learning and exam revision and is not a clinical medical diagnosis. Always consult qualified healthcare professionals for medical decisions.
                </p>
              </div>
            )}

            {modalType === "contact" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Contact</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Platform Developer: <strong>Chukwuemeka Victor</strong><br />
                  Email: chukwuemekavictor726@gmail.com<br />
                  Focus: Academic Examination Preparation &amp; CBT Learning
                </p>
              </div>
            )}

            <div className="pt-4 text-right">
              <button
                onClick={() => setModalType(null)}
                className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
};
