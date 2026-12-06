import type { ReactNode } from "react";

export function highlightWord(sentence: string, target: string): ReactNode {
  const clean = target.trim();
  if (!clean) return sentence;

  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = sentence.split(regex);

  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-amber-200/80 px-1 py-0.5 font-semibold text-amber-950"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function cefrBadgeClass(cefr: string): string {
  switch (cefr) {
    case "A1":
      return "bg-slate-100 text-slate-700 border-slate-200";
    case "A2":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "B1":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "B2":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "C1":
      return "bg-purple-50 text-purple-700 border-purple-200";
    case "C2":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}
