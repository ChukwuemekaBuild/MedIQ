import React, { useState } from "react";
import { Upload, ZoomIn, ZoomOut, Loader2, AlertCircle, Image as ImageIcon } from "lucide-react";
import { MarkdownView } from "./MarkdownView";
import bloodSmearImg from "../assets/images/histology_blood_smear_1798199634371.jpg";
import liverLobuleImg from "../assets/images/histology_liver_lobule_1798199635383.jpg";
import heartImg from "../assets/images/anatomy_cardiovascular_heart_1798199631092.jpg";
import lungsImg from "../assets/images/anatomy_respiratory_lungs_1798199632570.jpg";
import brainImg from "../assets/images/anatomy_nervous_brain_1798199633212.jpg";

const LIBRARY_ITEMS = [
  {
    id: "lib-blood",
    title: "Normal Peripheral Blood Smear",
    category: "Hematology · Microscopy",
    image: bloodSmearImg,
    reference: "MedIQ Teaching Slide Atlas (Wright-Giemsa, 100x oil)",
    description: "Inspect central pallor of erythrocytes, lobulated neutrophil nucleus, and compact lymphocyte chromatin.",
  },
  {
    id: "lib-liver",
    title: "Hepatic Lobule & Portal Triad",
    category: "Histology · H&E Stain",
    image: liverLobuleImg,
    reference: "MedIQ Teaching Slide Atlas (H&E stain)",
    description: "Radiating hepatocyte cords, hepatic sinusoids, central vein (CV), and portal triad corner.",
  },
  {
    id: "lib-heart",
    title: "Coronal Section of Human Heart",
    category: "Gross Anatomy · Cardiovascular",
    image: heartImg,
    reference: "MedIQ Anatomical Plate Series",
    description: "Compare right vs left ventricular wall thickness, chordae tendineae, and great vessel outflow.",
  },
  {
    id: "lib-lungs",
    title: "Tracheobronchial Tree & Alveoli",
    category: "Gross Anatomy · Respiratory",
    image: lungsImg,
    reference: "MedIQ Anatomical Plate Series",
    description: "Cartilaginous tracheal rings, main bronchi branching, and alveolar gas-exchange cutaway.",
  },
  {
    id: "lib-brain",
    title: "Sagittal Brain Cross-Section",
    category: "Neuroanatomy · CNS",
    image: brainImg,
    reference: "MedIQ Anatomical Plate Series",
    description: "Corpus callosum, thalamus, cerebellum arbor vitae, pons, and medulla oblongata.",
  },
];

export const MedicalImageLearning: React.FC = () => {
  const [selected, setSelected] = useState(LIBRARY_ITEMS[0]);
  const [zoom, setZoom] = useState(1);

  // Image-to-Learning Upload state
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadBase64, setUploadBase64] = useState("");
  const [uploadMime, setUploadMime] = useState("image/jpeg");
  const [uploadQuestion, setUploadQuestion] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState("");
  const [error, setError] = useState("");

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Please select a PNG, JPEG, or WebP educational image.");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError("Image must be smaller than 6 MB.");
      return;
    }
    setError("");
    setUploadMime(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      setUploadPreview(result);
      setUploadBase64(result.split(",")[1] || "");
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadBase64) return;
    setAnalyzing(true);
    setError("");
    setAnalysis("");
    try {
      const res = await fetch("/api/ai/image-to-learning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: uploadBase64,
          mimeType: uploadMime,
          question: uploadQuestion,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Analysis failed.");
      setAnalysis(data.analysis);
    } catch (err: any) {
      setError(err?.message || "Could not analyze uploaded image.");
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
          Learn · Histology Library & AI Image-to-Learning
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Medical Image Learning
        </h1>
      </div>

      {/* Image Library Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-4 space-y-2.5">
          {LIBRARY_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setSelected(item);
                setZoom(1);
              }}
              className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                selected.id === item.id
                  ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/40"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="text-[11px] text-slate-500">{item.category}</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                {item.title}
              </div>
            </button>
          ))}
        </aside>

        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{selected.title}</h2>
              <p className="text-xs text-slate-500">{selected.reference}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums px-1.5">{Math.round(zoom * 100)}%</span>
              <button
                onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-auto rounded-lg bg-slate-950 max-h-[420px] flex items-center justify-center">
            <img
              src={selected.image}
              alt={selected.title}
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[400px] w-auto object-contain transition-transform duration-150 origin-center"
            />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">{selected.description}</p>
        </section>
      </div>

      {/* Image-to-Learning AI Upload */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Image-to-Learning Upload
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Upload a diagram, labelled illustration, histology slide, or exam image. AI explains visible academic content and flags uncertainty honestly. Educational use only.
          </p>
        </div>

        <form onSubmit={handleAnalyze} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-3">
            <label className="flex flex-col items-center justify-center h-44 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-500 cursor-pointer p-4 text-center">
              {uploadPreview ? (
                <img
                  src={uploadPreview}
                  alt="Uploaded educational material"
                  className="max-h-36 object-contain rounded"
                />
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-400 mb-2" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Click to select PNG, JPEG, or WebP
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1">Max 6 MB</span>
                </>
              )}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileChange} className="sr-only" />
            </label>

            <input
              type="text"
              value={uploadQuestion}
              onChange={(e) => setUploadQuestion(e.target.value)}
              placeholder="Optional question (e.g. Identify the labelled structures)"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            />

            <button
              type="submit"
              disabled={!uploadBase64 || analyzing}
              className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
              <span>{analyzing ? "Analyzing Image..." : "Analyze & Generate Questions"}</span>
            </button>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {analysis ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                <MarkdownView content={analysis} />
              </div>
            ) : (
              <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-center text-xs text-slate-500">
                Uploaded image explanation and follow-up practice questions will appear here.
              </div>
            )}
          </div>
        </form>
      </section>
    </div>
  );
};
