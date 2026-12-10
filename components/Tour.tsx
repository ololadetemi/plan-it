"use client";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

export type TourStep = {
  target: string;   // points at the first element with data-tour="<target>"
  title: string;
  text: React.ReactNode;
  before?: () => void; // e.g. open or close a menu
  always?: boolean;     // keep the step even if the target only appears after `before`
};

/** A spotlight walkthrough with Next / Got it. Steps whose element is missing are skipped unless marked `always`. */
export default function Tour({ steps, onDone }: { steps: TourStep[]; onDone: () => void }) {
  const [live] = useState(() => steps.filter((s) => s.always || document.querySelector(`[data-tour="${s.target}"]`)));
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = live[i];

  const measure = useCallback(() => {
    const el = step && document.querySelector(`[data-tour="${step.target}"]`);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    step.before?.();
    const find = () => document.querySelector(`[data-tour="${step.target}"]`);
    find()?.scrollIntoView({ block: "center", behavior: "smooth" });
    measure();
    const t1 = setTimeout(() => { find()?.scrollIntoView({ block: "center", behavior: "smooth" }); measure(); }, 60);
    const t2 = setTimeout(measure, 380); // after the scroll settles
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [step, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [measure]);

  useEffect(() => { if (!live.length) onDone(); }, [live, onDone]);
  if (!step) return null;

  const last = i === live.length - 1;
  const next = () => (last ? onDone() : setI(i + 1));
  const vw = window.innerWidth, vh = window.innerHeight;
  const width = Math.min(320, vw - 24);
  const tip: React.CSSProperties = { width };
  if (rect) {
    tip.left = Math.max(12, Math.min(vw - width - 12, rect.left + rect.width / 2 - width / 2));
    if (rect.bottom + 210 < vh) tip.top = rect.bottom + 14;
    else tip.bottom = vh - rect.top + 14;
  } else { tip.left = (vw - width) / 2; tip.top = vh / 3; }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="tour-block" />
      {rect && <div className="tour-ring" style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }} />}
      <div className="tour-tip" style={tip}>
        {live.length > 1 && <p className="tour-count">{i + 1} of {live.length}</p>}
        <p className="tour-title" id="tour-title">{step.title}</p>
        <p className="tour-text">{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="pill solid" autoFocus onClick={next}>{last ? "Got it" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
