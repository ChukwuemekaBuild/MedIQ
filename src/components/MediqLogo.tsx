import React from "react";

const BASE_URL = import.meta.env.BASE_URL || "/";

export const INSTITUTION_CREST_LOGO =
  `${BASE_URL}assets/aistudio/Screenshot_2026-11-30_031951_ebdd5a2e.png`;
export const MEDIQ_WORDMARK_LOGO =
  `${BASE_URL}assets/aistudio/Screenshot_2026-12-26_124840_5b500fb0.png`;

interface MediqLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showTagline?: boolean;
}

export const MediqLogo: React.FC<MediqLogoProps> = ({
  className = "",
  size = "md",
  showTagline = true,
}) => {
  const containerStyles = {
    sm: "px-1 py-0.5 gap-1 sm:px-1.5 sm:gap-1.5 rounded-xl",
    md: "px-2.5 py-1.5 gap-2.5 rounded-2xl",
    lg: "px-3.5 py-2 gap-3.5 rounded-2xl",
  };

  const imgHeights = {
    sm: "h-7 w-7 sm:h-8 sm:w-8",
    md: "h-11 w-11",
    lg: "h-16 w-16",
  };

  const wordmarkHeights = {
    sm: "h-7 sm:h-8 w-auto max-w-[38px] sm:max-w-[44px]",
    md: "h-11 w-auto max-w-[60px]",
    lg: "h-16 w-auto max-w-[84px]",
  };

  const dividerHeights = {
    sm: "h-5",
    md: "h-8",
    lg: "h-11",
  };

  const titleSizes = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
  };

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div
        className={`inline-flex items-center bg-white border border-slate-200/80 dark:border-white/15 shadow-xs shrink-0 ${containerStyles[size]}`}
      >
        <img
          src={INSTITUTION_CREST_LOGO}
          alt="Institutional Crest — Scientia ad Utiliter Vivendum"
          className={`object-contain shrink-0 ${imgHeights[size]}`}
          loading="eager"
          decoding="async"
        />
        <span
          aria-hidden="true"
          className={`w-px bg-slate-200 shrink-0 ${dividerHeights[size]}`}
        />
        <img
          src={MEDIQ_WORDMARK_LOGO}
          alt="MedIQ — Learn. Analyze. Excel."
          className={`object-contain shrink-0 [clip-path:polygon(0%_0%,85%_0%,85%_22%,100%_22%,100%_100%,0%_100%)] ${wordmarkHeights[size]}`}
          loading="eager"
          decoding="async"
        />
      </div>

      {showTagline && (
        <div className={`flex flex-col justify-center ${size === "sm" ? "hidden sm:flex" : "flex"}`}>
          <span
            className={`font-extrabold tracking-tight text-slate-900 dark:text-white leading-none ${titleSizes[size]}`}
          >
            MEDIQ
          </span>
          <span className="text-[10px] uppercase tracking-widest text-teal-600 dark:text-teal-400 font-semibold leading-none mt-1 whitespace-nowrap">
            Learn · Analyze · Excel
          </span>
        </div>
      )}
    </div>
  );
};
