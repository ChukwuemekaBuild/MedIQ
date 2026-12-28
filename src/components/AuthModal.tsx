import React, { useState } from "react";
import { UserProfile } from "../types";
import { MediqLogo } from "./MediqLogo";
import { useFirebase } from "../contexts/FirebaseContext";
import { X, ShieldCheck, CheckCircle2, AlertCircle, Loader2, LogOut } from "lucide-react";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onLoginSuccess }) => {
  const { firebaseUser, profile, signInWithGoogle, signOutUser } = useFirebase();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);
    try {
      const signedProfile = await signInWithGoogle();
      if (signedProfile) {
        onLoginSuccess(signedProfile);
        setSuccessMsg(`Signed in as ${signedProfile.fullName}.`);
        window.setTimeout(() => {
          setSuccessMsg("");
          onClose();
        }, 700);
      }
    } catch (err: any) {
      const msg =
        err?.code === "auth/popup-closed-by-user"
          ? "Sign-in window was closed before completing authentication."
          : err?.code === "auth/popup-blocked"
          ? "Browser blocked the Google sign-in popup. Please allow popups for this site and retry."
          : err?.message || "Unable to complete Google sign-in.";
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await signOutUser();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Sign-out failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 text-slate-900 dark:text-slate-100 relative shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-3 pr-6">
          <MediqLogo size="md" showTagline={false} />
          <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400 text-xs font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            <span>Secure Account Access</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {firebaseUser ? "Your MedIQ Account" : "Sign In to MedIQ"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Sync your CBT attempts, spaced-repetition flashcards, study plans, saved notes, and textbook bookmarks securely across devices.
          </p>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {firebaseUser ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {profile?.fullName || firebaseUser.displayName || "MedIQ Learner"}
              </p>
              <p className="text-xs text-slate-500">{firebaseUser.email}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400 pt-1">
                Role: {profile?.role || "student"}
              </p>
            </div>
            <button
              onClick={handleSignOut}
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-800 dark:text-slate-200 hover:text-rose-600 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-3 shadow-sm transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Connecting to Google...</span>
                </>
              ) : (
                <>
                  <span className="w-5 h-5 rounded-full bg-white text-teal-700 font-bold text-xs flex items-center justify-center">
                    G
                  </span>
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              <strong className="text-slate-700 dark:text-slate-200">Authentication Note:</strong> This workspace uses real Firebase Authentication with Google Sign-In. Email/password registration is intentionally disabled here instead of simulated locally.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
