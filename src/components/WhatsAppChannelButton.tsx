import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, X } from "lucide-react";

export const WHATSAPP_CHANNEL_URL =
  "https://whatsapp.com/channel/0029VbEejUgIHphBa4BuZT2q";

const WhatsAppGlyph: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.2h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.85 9.85 0 0 0 12.04 2Zm5.82 14.23c-.25.69-1.45 1.33-2 1.41-.51.08-1.15.11-1.85-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.27-5.06-4.47-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37h.57c.18 0 .43-.07.67.51.25.6.84 2.05.91 2.2.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.6.17.3.77 1.27 1.66 2.06 1.14 1.02 2.1 1.33 2.4 1.48.3.15.47.12.64-.07.17-.2.74-.87.94-1.16.2-.3.39-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.35.07.12.07.72-.18 1.41Z" />
  </svg>
);

interface WhatsAppChannelButtonProps {
  variant?: "navbar" | "hero" | "button" | "footer";
  label?: string;
  className?: string;
}

export const WhatsAppChannelButton: React.FC<WhatsAppChannelButtonProps> = ({
  variant = "button",
  label,
  className = "",
}) => {
  const [showFallback, setShowFallback] = useState(false);
  const [copied, setCopied] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!showFallback) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setShowFallback(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowFallback(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [showFallback]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(WHATSAPP_CHANNEL_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard contexts
      const input = document.createElement("input");
      input.value = WHATSAPP_CHANNEL_URL;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleLinkClick = () => {
    // Keep the native <a> navigation intact so Android App Links / browsers open WhatsApp directly.
    // Also surface a non-blocking helper in case an embedded iframe/WebView blocks new tabs.
    setShowFallback(true);
  };

  const popoverAlign =
    variant === "navbar" ? "right-0 top-full mt-2" : "left-0 top-full mt-2";

  const anchorContent = () => {
    if (variant === "navbar") {
      return (
        <a
          href={WHATSAPP_CHANNEL_URL}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          onClick={handleLinkClick}
          title="Join our WhatsApp Channel for updates, study tips & announcements"
          aria-label="Join WhatsApp Channel"
          className={`relative z-10 pointer-events-auto cursor-pointer inline-flex items-center gap-1.5 h-8 sm:h-9 px-2 sm:px-3 rounded-xl bg-[#25D366] hover:bg-[#1fb858] active:bg-[#1aa34d] text-slate-950 font-bold text-xs shadow-xs transition-colors whitespace-nowrap shrink-0 ${className}`}
        >
          <WhatsAppGlyph className="w-4 h-4" />
          <span className="hidden md:inline">{label || "WhatsApp Channel"}</span>
          <span className="hidden sm:inline md:hidden">Channel</span>
        </a>
      );
    }

    if (variant === "hero") {
      return (
        <a
          href={WHATSAPP_CHANNEL_URL}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          onClick={handleLinkClick}
          className={`relative z-10 pointer-events-auto cursor-pointer px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#1fb858] active:bg-[#1aa34d] text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-xs whitespace-nowrap ${className}`}
        >
          <WhatsAppGlyph className="w-4 h-4" />
          <span>{label || "Join WhatsApp Channel"}</span>
          <ExternalLink className="w-3.5 h-3.5 opacity-80" />
        </a>
      );
    }

    if (variant === "footer") {
      return (
        <a
          href={WHATSAPP_CHANNEL_URL}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          onClick={handleLinkClick}
          className={`relative z-10 pointer-events-auto cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1fb858] active:bg-[#1aa34d] text-slate-950 text-xs font-bold shadow-xs transition-colors ${className}`}
        >
          <WhatsAppGlyph className="w-4 h-4" />
          <span>{label || "Join Our WhatsApp Channel"}</span>
          <ExternalLink className="w-3.5 h-3.5 opacity-80" />
        </a>
      );
    }

    return (
      <a
        href={WHATSAPP_CHANNEL_URL}
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
        onClick={handleLinkClick}
        className={`relative z-10 pointer-events-auto cursor-pointer inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1fb858] active:bg-[#1aa34d] text-slate-950 text-xs font-bold shadow-xs transition-colors whitespace-nowrap ${className}`}
      >
        <WhatsAppGlyph className="w-4 h-4" />
        <span>{label || "WhatsApp Channel"}</span>
        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
      </a>
    );
  };

  return (
    <span ref={wrapRef} className="relative inline-flex shrink-0">
      {anchorContent()}
      {showFallback && (
        <div
          role="dialog"
          aria-label="WhatsApp Channel link options"
          className={`absolute ${popoverAlign} z-50 w-72 max-w-[85vw] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 text-left space-y-2.5 text-xs`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <WhatsAppGlyph className="w-3.5 h-3.5 text-[#1fb858]" />
                MedIQ WhatsApp Channel
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                If WhatsApp didn&apos;t open automatically (e.g. inside an in-app browser), open directly or copy the link.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFallback(false)}
              aria-label="Close WhatsApp options"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={WHATSAPP_CHANNEL_URL}
              target="_top"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              onClick={() => setShowFallback(false)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1fb858] text-slate-950 font-bold text-[11px]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Directly
            </a>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-[11px]"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy Link"}
            </button>
          </div>
        </div>
      )}
    </span>
  );
};
