import React, { useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { AlertTriangle, Microscope, FlaskConical, ShieldCheck } from "lucide-react";
import bloodSmearImg from "../assets/images/histology_blood_smear_1798199634371.jpg";
import liverLobuleImg from "../assets/images/histology_liver_lobule_1798199635383.jpg";

const SLIDES = [
  {
    id: "blood",
    title: "Peripheral Blood Smear (Wright-Giemsa)",
    image: bloodSmearImg,
    findings:
      "Normal biconcave erythrocytes with central pallor (~1/3 diameter), multilobed segmented neutrophil, mature small lymphocyte with dense nucleus, and scattered purple platelets.",
    magnificationNote: "100x oil immersion recommended for differential WBC count and RBC morphology.",
  },
  {
    id: "liver",
    title: "Normal Hepatic Lobule (H&E Stain)",
    image: liverLobuleImg,
    findings:
      "Radial plates of eosinophilic hepatocytes converging toward a central vein (CV), separated by hepatic sinusoids. Portal triad (hepatic arteriole, portal vein branch, bile duct) anchors the corner.",
    magnificationNote: "10x–40x objective ideal for lobular architecture and triad evaluation.",
  },
];

export const VirtualLab: React.FC = () => {
  const [labTab, setLabTab] = useState<"microscopy" | "kinetics" | "safety">("microscopy");

  // Microscopy simulator controls
  const [slideId, setSlideId] = useState("blood");
  const [magnification, setMagnification] = useState(40);
  const [focusOffset, setFocusOffset] = useState(0); // 0 = crisp focus
  const [brightness, setBrightness] = useState(100);

  // Enzyme kinetics simulator controls
  const [vmax, setVmax] = useState(100);
  const [km, setKm] = useState(20);
  const [inhibitorConc, setInhibitorConc] = useState(15);

  // Safety assessment
  const [safetyChecks, setSafetyChecks] = useState<Record<string, boolean>>({});

  const slide = SLIDES.find((s) => s.id === slideId) || SLIDES[0];

  const kineticsData = useMemo(() => {
    const ki = 10;
    const apparentKm = km * (1 + inhibitorConc / ki);
    const pts = [];
    for (let s = 0; s <= 120; s += 10) {
      pts.push({
        substrate: s,
        normal: Math.round((vmax * s) / (km + s)),
        competitive: Math.round((vmax * s) / (apparentKm + s)),
      });
    }
    return pts;
  }, [vmax, km, inhibitorConc]);

  const safetyItems = [
    { id: "ppe", text: "Wear lab coat, disposable nitrile gloves, and eye protection before opening clinical specimens." },
    { id: "sharps", text: "Dispose of needles and broken slides immediately into puncture-resistant sharps containers without recapping." },
    { id: "bsc", text: "Handle aerosol-generating microbiological cultures inside a certified Biosafety Cabinet (BSL-2/3)." },
    { id: "decon", text: "Decontaminate benchtops with 10% freshly prepared sodium hypochlorite after specimen work." },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
            Learn · Interactive Scientific Simulations
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Virtual Laboratory
          </h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
          <button
            onClick={() => setLabTab("microscopy")}
            className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 ${
              labTab === "microscopy" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <Microscope className="w-3.5 h-3.5" /> Microscopy
          </button>
          <button
            onClick={() => setLabTab("kinetics")}
            className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 ${
              labTab === "kinetics" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" /> Enzyme Kinetics
          </button>
          <button
            onClick={() => setLabTab("safety")}
            className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 ${
              labTab === "safety" ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Biosafety
          </button>
        </div>
      </div>

      <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          Educational simulation notice: This virtual laboratory supports conceptual learning and does not replace supervised wet-laboratory training or clinical diagnostics.
        </span>
      </div>

      {labTab === "microscopy" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Interactive Viewport */}
          <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-xl p-6 flex flex-col items-center justify-center space-y-4">
            <div className="w-full max-w-md aspect-square rounded-full overflow-hidden border-4 border-slate-700 bg-black relative">
              <img
                src={slide.image}
                alt={slide.title}
                referrerPolicy="no-referrer"
                style={{
                  transform: `scale(${magnification / 25})`,
                  filter: `blur(${Math.abs(focusOffset) * 0.45}px) brightness(${brightness}%)`,
                }}
                className="w-full h-full object-cover transition-all duration-150"
              />
            </div>
            <p className="text-xs font-mono text-slate-400 tabular-nums">
              Objective: {magnification}x · Focus offset: {focusOffset} µm · Illumination: {brightness}%
            </p>
          </div>

          {/* Control Deck */}
          <aside className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 text-xs">
            <div className="space-y-2">
              <span className="font-semibold text-slate-900 dark:text-white">Select Teaching Slide</span>
              <div className="grid grid-cols-1 gap-2">
                {SLIDES.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSlideId(s.id)}
                    className={`text-left px-3 py-2 rounded-lg border ${
                      slideId === s.id
                        ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 font-semibold"
                        : "border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Objective Magnification</span>
                <span className="font-mono tabular-nums">{magnification}x</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[10, 25, 40, 100].map((m) => (
                  <button
                    key={m}
                    onClick={() => setMagnification(m)}
                    className={`py-1.5 rounded font-mono ${
                      magnification === m ? "bg-teal-600 text-white" : "bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {m}x
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Fine Focus Adjustment</span>
                <span className="font-mono tabular-nums">{focusOffset === 0 ? "In Focus" : `${focusOffset} µm`}</span>
              </div>
              <input
                type="range"
                min={-10}
                max={10}
                value={focusOffset}
                onChange={(e) => setFocusOffset(Number(e.target.value))}
                className="w-full accent-teal-600"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Condenser Illumination</span>
                <span className="font-mono tabular-nums">{brightness}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={140}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full accent-teal-600"
              />
            </label>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-white">Expected Microscopic Findings</div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{slide.findings}</p>
              <p className="text-[11px] text-slate-500">{slide.magnificationNote}</p>
            </div>
          </aside>
        </div>
      )}

      {labTab === "kinetics" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Michaelis-Menten Enzyme Kinetics Simulation
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Observe how a competitive inhibitor increases apparent Km without altering Vmax.
              </p>
            </div>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={kineticsData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="substrate" label={{ value: "[Substrate] mM", position: "insideBottom", offset: -4 }} fontSize={11} />
                  <YAxis label={{ value: "Velocity v", angle: -90, position: "insideLeft" }} fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="normal" name="Uninhibited Enzyme" stroke="#0d9488" strokeWidth={2.5} dot={false} />
                  <Line type="monotone" dataKey="competitive" name="With Competitive Inhibitor" stroke="#dc2626" strokeWidth={2.5} strokeDasharray="5 5" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 text-xs">
            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Vmax (max rate)</span>
                <span className="font-mono tabular-nums">{vmax} µmol/min</span>
              </div>
              <input type="range" min={40} max={150} value={vmax} onChange={(e) => setVmax(Number(e.target.value))} className="w-full accent-teal-600" />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Baseline Km</span>
                <span className="font-mono tabular-nums">{km} mM</span>
              </div>
              <input type="range" min={5} max={50} value={km} onChange={(e) => setKm(Number(e.target.value))} className="w-full accent-teal-600" />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium">Competitive Inhibitor [I]</span>
                <span className="font-mono tabular-nums">{inhibitorConc} mM</span>
              </div>
              <input type="range" min={0} max={50} value={inhibitorConc} onChange={(e) => setInhibitorConc(Number(e.target.value))} className="w-full accent-rose-600" />
            </label>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 space-y-1">
              <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                Apparent Km = {(km * (1 + inhibitorConc / 10)).toFixed(1)} mM
              </div>
              <p className="text-slate-600 dark:text-slate-300">
                Vmax remains {vmax} µmol/min because high substrate concentrations outcompete the inhibitor at the active site.
              </p>
            </div>
          </aside>
        </div>
      )}

      {labTab === "safety" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Core Clinical Laboratory Biosafety Verification
          </h2>
          <div className="space-y-2.5 text-xs">
            {safetyItems.map((item) => (
              <label
                key={item.id}
                className="flex items-start gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={Boolean(safetyChecks[item.id])}
                  onChange={(e) =>
                    setSafetyChecks((prev) => ({ ...prev, [item.id]: e.target.checked }))
                  }
                  className="mt-0.5 rounded text-teal-600"
                />
                <span className="text-slate-700 dark:text-slate-200 leading-relaxed">{item.text}</span>
              </label>
            ))}
          </div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400 tabular-nums">
            Completed: {Object.values(safetyChecks).filter(Boolean).length} / {safetyItems.length} safety controls reviewed.
          </p>
        </div>
      )}
    </div>
  );
};
