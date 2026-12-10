"use client";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

export type TourStep = { target: string; title: string; text: string };

/** A short spotlight walkthrough. Each step points at the first element with data-tour="<target>"; steps whose element is missing are skipped. */
export default function Tour({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const [live] = useState(() => steps.filter((s) => document.querySelector(`[data-tour="${s.target}"]`)));
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = live[i];

  const measure = useCallback(() => {
    const el = step && document.querySelector(`[data-tour="${step.target}"]`);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    document.querySelector(`[data-tour="${step.target}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    measure();
    const t = setTimeout(measure, 350); // after the scroll settles
    return () => clearTimeout(t);
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [measure]);

  useEffect(() => { if (!live.length) onDone(); }, [live, onDone]);
  if (!step) return null;

  const last = i === live.length - 1;
  const vw = window.innerWidth, vh = window.innerHeight;
  const width = Math.min(320, vw - 24);
  const tip: React.CSSProperties = { width };
  if (rect) {
    tip.left = Math.max(12, Math.min(vw - width - 12, rect.left + rect.width / 2 - width / 2));
    if (rect.bottom + 190 < vh) tip.top = rect.bottom + 14;
    else tip.bottom = vh - rect.top + 14;
  } else { tip.left = (vw - width) / 2; tip.top = vh / 3; }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="tour-block" />
      {rect && <div className="tour-ring" style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }} />}
      <div className="tour-tip" style={tip}>
        <p className="tour-count">{i + 1} of {live.length}</p>
        <p className="tour-title" id="tour-title">{step.title}</p>
        <p className="tour-text">{step.text}</p>
        <div className="tour-actions">
          {!last && <button type="button" className="tour-skip" onClick={onDone}>Skip tips</button>}
          <button type="button" className="pill solid" autoFocus onClick={() => (last ? onDone() : setI(i + 1))}>{last ? "Got it" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
