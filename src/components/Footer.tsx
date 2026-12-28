import React, { useState } from "react";
import { MediqLogo } from "./MediqLogo";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import { ShieldCheck, Heart, AlertTriangle, X } from "lucide-react";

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
            An intelligent healthcare learning and clinical education platform designed for students, practitioners, and researchers.
          </p>
          <div className="flex flex-col items-start gap-2.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800/50 text-teal-700 dark:text-teal-300 text-[11px] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified Educational Platform</span>
            </div>
            <WhatsAppChannelButton variant="footer" />
          </div>
        </div>

        {/* Col 2: Core Platform Navigation */}
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Platform Features
          </h4>
          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium">
            <li><a href="#explore" onClick={navClick("explore")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">MedIQ Explore & Research</a></li>
            <li><a href="#quiz-engine" onClick={navClick("quiz-engine")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">CBT Simulator & Quiz Engine</a></li>
            <li><a href="#ai-tutor" onClick={navClick("ai-tutor")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Adaptive AI Tutor</a></li>
            <li><a href="#anatomy" onClick={navClick("anatomy")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Anatomy & Virtual Lab</a></li>
            <li><a href="#ml-tools" onClick={navClick("healthcare-ai")} className="hover:text-teal-600 dark:hover:text-teal-400 transition-colors">Heart Disease ML Predictor</a></li>
          </ul>
        </div>

        {/* Col 3: Target Audience */}
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Who It's For
          </h4>
          <p className="text-xs text-teal-700 dark:text-teal-400 font-bold">
            For students and clinical practitioners
          </p>
          <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <li>• Medical Laboratory Science Students</li>
            <li>• Health Science Students</li>
            <li>• Clinical Practitioners & Technologists</li>
            <li>• Healthcare Educators</li>
            <li>• Medical Researchers</li>
          </ul>
        </div>

        {/* Col 4: Vision & Legal */}
        <div className="space-y-3">
          <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Core Vision
          </h4>
          <p className="text-xs italic text-teal-600 dark:text-teal-400 font-semibold">
            "Learn smarter • Analyze better • Excel in healthcare"
          </p>
          <div className="pt-2 flex flex-wrap gap-2 text-xs font-medium">
            <button
              onClick={() => setModalType("privacy")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Privacy Policy
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <button
              onClick={() => setModalType("terms")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Terms of Service
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <button
              onClick={() => setModalType("disclaimer")}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline underline-offset-2"
            >
              Medical Disclaimer
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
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
          <strong className="text-slate-700 dark:text-slate-200 font-semibold">Educational Safety Standard:</strong> MEDIQ is an educational technology platform. Machine-learning predictions and AI generated information are for learning and academic analysis only and do NOT constitute confirmed medical diagnoses. Always consult qualified healthcare professionals for medical decisions.
        </p>
      </div>

      {/* Professional Polish Bottom Bar */}
      <div className="max-w-7xl mx-auto pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
        <div className="flex flex-wrap items-center gap-3">
          <span>Powered by <strong className="text-slate-800 dark:text-slate-200">MEDIQ</strong></span>
          <span className="w-1 h-1 bg-slate-300 dark:bg-slate-700 rounded-full hidden sm:inline-block"></span>
          <span>For students and clinical practitioners</span>
          <span className="w-1 h-1 bg-slate-300 dark:bg-slate-700 rounded-full hidden sm:inline-block"></span>
          <span className="text-teal-600 dark:text-teal-400 font-semibold">Learn smarter • Analyze better • Excel in healthcare</span>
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
                  MEDIQ prioritizes data protection. We do not sell or expose personal user data. Clinical ML tools operate using anonymized parameter vectors. Patient names entered in record fields are strictly transient and never transmitted to machine-learning models or external third parties.
                </p>
              </div>
            )}

            {modalType === "terms" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Terms of Service</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  By using MEDIQ, you agree that the platform is designed exclusively for educational, self-assessment, and academic research purposes. Quiz questions and AI responses are verified against standard clinical textbooks.
                </p>
              </div>
            )}

            {modalType === "disclaimer" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-amber-600 dark:text-amber-400 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" /> Medical Disclaimer
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  "This result is generated by a machine-learning model and is not a medical diagnosis. It should not replace evaluation, diagnosis or treatment by a qualified healthcare professional."
                </p>
              </div>
            )}

            {modalType === "contact" && (
              <div className="space-y-3">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Contact Developer</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Platform Developer: <strong>Chukwuemeka Victor</strong><br />
                  Email: chukwuemekavictor726@gmail.com<br />
                  Purpose: Healthcare AI & Educational Innovation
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
