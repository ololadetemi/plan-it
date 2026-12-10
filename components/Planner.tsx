"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Tour, { type TourStep } from "./Tour";
import {
  PALETTE, addDays, api, fmtDate, fmtTime, sortTasks, todayStr, tomorrowStr, ymd, type Profile, type Task,
} from "@/lib/client";
import { dateInTz, isInactive, isWeekday, stalled } from "@/lib/accountability";
import type { Pwa } from "./usePwa";
import {
  COUNT_LINES, ENCOURAGE, ENCOURAGE_ALL, QUOTES, STREAK_LINES, STREAK_MILESTONES, THEME_META, isCountMilestone,
} from "@/lib/content";

type View = "today" | "tomorrow" | "later" | "done";
const NEW_CAT = "__new__";
const CONFETTI_COLORS = ["#e58fb0", "#c2467f", "#9b83cf", "#f7c6da", "#fbd9cc"];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

type Toast = { text: string; action?: { label: string; fn: () => void } } | null;
type Overlay = { title: string; sub: string } | null;

const TOUR_STEPS: TourStep[] = [
  { target: "star", title: "Star a task you do often", text: "Tap ☆ and it is saved in Reuse, so you can add it again in one tap." },
  { target: "move", title: "Move it to tomorrow", text: "Today too full? Tap ↷ and the task moves to tomorrow." },
  { target: "delete", title: "Delete a task", text: "Tap × to remove a task. You get a few seconds to undo." },
  { target: "reuse", title: "Reuse a task", text: "Tap Reuse to add a starred or recent task without typing it. Tap × on one to take it off the list." },
  { target: "settings", title: "Your settings", text: "Tap ⚙ to edit your profile, add Plan-it to your home screen, turn on notifications, or see these tips again." },
];

const REMIND_SNOOZE = "planit-reminders-snooze"; // per device: install and notification state are per device

export default function Planner({ profile, tasks, setTasks, reload, saveProfile, onEditProfile, onSignOut, onDeleteAccount, pwa }: {
  profile: Profile; tasks: Task[]; setTasks: React.Dispatch<React.SetStateAction<Task[]>>; reload: () => void;
  saveProfile: (p: Partial<Profile>) => Promise<void>; onEditProfile: () => void; onSignOut: () => void; onDeleteAccount: (password: string) => Promise<string | null>; pwa: Pwa;
}) {
  const meta = THEME_META[profile.theme] ?? THEME_META.pink;
  const [view, setView] = useState<View>("today");
  const [banner, setBanner] = useState<{ type: "plan" } | { type: "reminder"; text: string } | null>(null);
  useEffect(() => { // opened from a notification: /?plan=1 or /?reminder=...
    const q = new URLSearchParams(window.location.search);
    if (q.get("plan")) { setView("tomorrow"); setBanner({ type: "plan" }); }
    else if (q.get("reminder")) setBanner({ type: "reminder", text: q.get("reminder")!.slice(0, 140) });
    if (q.has("plan") || q.has("reminder")) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const [quote, setQuote] = useState("");
  const [toast, setToast] = useState<Toast>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [celebration, setCelebration] = useState<Overlay>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [tour, setTour] = useState(false);
  const [remindTour, setRemindTour] = useState(false);
  const [remindSnoozed, setRemindSnoozed] = useState(true); // true until this device's choice is read, so the card never flashes
  useEffect(() => { setRemindSnoozed(Number(localStorage.getItem(REMIND_SNOOZE) || 0) > Date.now()); }, []);
  const [delPw, setDelPw] = useState("");
  const [delErr, setDelErr] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [reuseOpen, setReuseOpen] = useState(false);
  const [prioOpen, setPrioOpen] = useState(false);
  const confettiRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [, tick] = useState(0);

  // form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(profile.categories[0] ?? "");
  const [newCat, setNewCat] = useState("");
  const [date, setDate] = useState("");
  const [priority, setPriority] = useState<Task["priority"]>("normal");
  const [dueTime, setDueTime] = useState("");
  const [formErr, setFormErr] = useState("");
  const [activeNow, setActiveNow] = useState(false);           // added or finished a task since this page loaded
  const [timing, setTiming] = useState<{ id: string; time: string } | null>(null); // "Give it a time" picker

  const newQuote = useCallback(() => setQuote((q) => { let n; do { n = pick(QUOTES); } while (QUOTES.length > 1 && n === q); return n; }), []);
  useEffect(() => { newQuote(); }, [newQuote]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  useEffect(() => { setDate(""); }, [view]);
  useEffect(() => {
    if (!profile.categories.includes(category) && category !== NEW_CAT) setCategory(profile.categories[0] ?? "");
  }, [profile.categories, category]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest(".prio-wrap")) setPrioOpen(false);
      if (!menuRef.current?.contains(t)) setMenuOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", esc); };
  }, []);

  const today = todayStr(), tomorrow = tomorrowStr();
  const catColor = (c: string) => PALETTE[Math.max(0, profile.categories.indexOf(c)) % PALETTE.length];

  function showToast(text: string, action?: { label: string; fn: () => void }) {
    setToast({ text, action });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), action ? 5000 : 2800);
  }

  function fireConfetti(count = 70) {
    const layer = confettiRef.current;
    if (!layer) return;
    const w = layer.clientWidth || 380;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("div");
      p.className = "confetti-piece";
      const size = 5 + Math.random() * 6, circle = Math.random() < 0.4;
      p.style.width = size + "px";
      p.style.height = (circle ? size : size * 1.8) + "px";
      p.style.left = Math.random() * w + "px";
      p.style.background = pick(CONFETTI_COLORS);
      if (circle) p.style.borderRadius = "50%";
      const dur = 1.6 + Math.random() * 1.2, delay = Math.random() * 0.35;
      p.style.setProperty("--spin", (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 360) + "deg");
      p.style.animation = `confettiFall ${dur}s ease-in ${delay}s forwards`;
      layer.append(p);
      setTimeout(() => p.remove(), (dur + delay) * 1000 + 100);
    }
  }
  function celebrate(t: string, s: string) { setCelebration({ title: t, sub: s }); fireConfetti(); }

  /* ---------- derived ---------- */
  const viewTasks = useMemo(() => {
    if (view === "today") return tasks.filter((t) => t.date === today || (t.date < today && (!t.done || (t.doneAt && ymd(new Date(t.doneAt)) === today))));
    if (view === "tomorrow") return tasks.filter((t) => t.date === tomorrow);
    if (view === "done") return tasks.filter((t) => t.done && t.doneAt);
    return tasks.filter((t) => t.date > tomorrow);
  }, [tasks, view, today, tomorrow]);

  /* ---------- mutations (optimistic, then server) ---------- */
  function patch(id: string, p: Partial<Task>) {
    setTasks((ts) => ts.map((t) => {
      if (t.id !== id) return t;
      const n = { ...t, ...p };
      // Same rules the server applies: +1 when moved to a later day, back to 0 when finished.
      if (p.done === true) n.movedCount = 0;
      else if (p.date && p.date > t.date) n.movedCount = (t.movedCount ?? 0) + 1;
      return n;
    }));
    api(`/api/tasks/${id}`, "PATCH", p).catch((e) => { showToast(e.message); reload(); });
  }

  function toggleDone(t: Task) {
    const done = !t.done;
    const doneAt = done ? Date.now() : null;
    const before = tasks;
    patch(t.id, { done, doneAt });
    if (!done) return;
    setActiveNow(true);
    const after = before.map((x) => (x.id === t.id ? { ...x, done, doneAt } : x));
    const total = after.filter((x) => x.done).length;
    const firstToday = !before.some((x) => x.done && x.doneAt && ymd(new Date(x.doneAt)) === today);
    const days = new Set(after.filter((x) => x.done && x.doneAt).map((x) => ymd(new Date(x.doneAt!))));
    let streak = 0;
    for (let i = 0; days.has(addDays(-i)); i++) streak++;

    const seen = new Set(profile.celebrated);
    const countKey = `count-${total}`, streakKey = `streak-${streak}-${today}`;
    if (isCountMilestone(total) && !seen.has(countKey)) {
      const [a, b] = COUNT_LINES[total] ?? [`${total} tasks completed`, days.size > 1 ? `Across ${days.size} days. That's real momentum.` : "That's real momentum. Be proud of this stretch."];
      celebrate(a, b);
      saveProfile({ celebrated: [...seen, countKey] });
    } else if (firstToday && STREAK_MILESTONES.includes(streak) && !seen.has(streakKey)) {
      const [a, b] = STREAK_LINES[streak];
      celebrate(a, b);
      saveProfile({ celebrated: [...seen, streakKey] });
    } else {
      const list = viewTasks.map((x) => (x.id === t.id ? { ...x, done } : x));
      const all = view === "today" && list.length > 0 && list.every((x) => x.done);
      showToast(pick(all ? ENCOURAGE_ALL : ENCOURAGE));
    }
  }

  // Tasks still open from today (or earlier), the ones the 9pm prompt offers to carry over.
  const unfinished = tasks.filter((t) => !t.done && t.date <= today);
  function moveAllToTomorrow() {
    unfinished.forEach((t) => patch(t.id, { date: tomorrow }));
    setBanner(null);
    setView("tomorrow");
    showToast(unfinished.length === 1 ? "Moved 1 task to tomorrow" : `Moved ${unfinished.length} tasks to tomorrow`);
  }

  function removeTask(t: Task) {
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    const deleted = api(`/api/tasks/${t.id}`, "DELETE").then(() => true, () => { reload(); return false; });
    showToast(`Deleted "${t.title}"`, {
      label: "Undo",
      fn: async () => {
        setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, t]));
        // Wait for the delete to land first, or the restore races it and the task ends up gone.
        if (!(await deleted)) return; // delete never happened, so the task is still there
        const { id, ...rest } = t;
        api("/api/tasks", "POST", { id, ...rest }).catch(() => reload());
      },
    });
  }

  function moveTask(t: Task, dir: -1 | 1, tier: Task[]) {
    const i = tier.findIndex((x) => x.id === t.id), o = tier[i + dir];
    if (!o) return;
    const a = t.order, b = o.order;
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, order: b } : x.id === o.id ? { ...x, order: a } : x)));
    Promise.all([api(`/api/tasks/${t.id}`, "PATCH", { order: b }), api(`/api/tasks/${o.id}`, "PATCH", { order: a })]).catch(reload);
  }

  async function addTask() {
    const name = title.trim();
    if (!name) { titleRef.current?.focus(); return; }
    let cat = category;
    let cats = profile.categories;
    if (cat === NEW_CAT) {
      const n = newCat.trim();
      if (!n) return showErr("Type a name for the new category.");
      const ex = cats.find((c) => c.toLowerCase() === n.toLowerCase());
      if (ex) cat = ex;
      else if (cats.length >= 5) return showErr("You can have up to 5 categories.");
      else { cat = n; cats = [...cats, n]; }
    }
    if (priority === "high" && !dueTime) return showErr("High priority tasks need a due time.");
    const t: Task = {
      id: uid(), title: name, category: cat, priority, date: date || defaultDate(), dueTime: priority === "high" ? dueTime : null,
      done: false, doneAt: null, order: Math.max(0, ...tasks.map((x) => x.order)) + 1,
    };
    try {
      if (cats !== profile.categories) await saveProfile({ categories: cats });
      setTasks((ts) => [...ts, t]);
      await api("/api/tasks", "POST", t);
    } catch (e: any) { showErr(e.message); reload(); return; }
    setActiveNow(true);
    if (profile.reuseHidden?.includes(name.toLowerCase())) saveProfile({ reuseHidden: profile.reuseHidden.filter((h) => h !== name.toLowerCase()) }).catch(() => {});
    setTitle(""); setNewCat(""); setCategory(cat); setPriority("normal"); setDueTime("");
    setReuseOpen(false);
    titleRef.current?.focus();
  }
  function showErr(m: string) { setFormErr(m); setTimeout(() => setFormErr((x) => (x === m ? "" : x)), 3500); }
  const defaultDate = () => (view === "tomorrow" ? tomorrow : view === "later" ? addDays(2) : today);

  /* ---------- accountability cards (weekdays only, by the account's time zone) ---------- */
  const acctToday = dateInTz(new Date(), profile.timezone);
  const dismissedKeys = profile.cardsDismissed?.date === acctToday ? profile.cardsDismissed.keys : [];
  const dismissCard = (key: string) => saveProfile({ cardsDismissed: { date: acctToday, keys: [...dismissedKeys, key] } }).catch(() => {});
  const stuck = isWeekday(acctToday) && !dismissedKeys.includes("stalled") ? stalled(tasks)[0] : undefined;
  const quiet = isWeekday(acctToday) && !activeNow && !dismissedKeys.includes("inactivity") && isInactive(profile.lastActivity, acctToday);

  /* ---------- first-time tips ---------- */
  const finishTour = useCallback(() => {
    setTour(false);
    if (!profile.tourDone) saveProfile({ tourDone: true }).catch(() => {});
  }, [profile.tourDone, saveProfile]);
  useEffect(() => { // once per account, on Today, when nothing else is on screen
    if (profile.tourDone || tour || view !== "today" || !tasks.some((t) => !t.done) || celebration || banner || menuOpen || reuseOpen) return;
    const t = setTimeout(() => setTour(true), 900);
    return () => clearTimeout(t);
  }, [profile.tourDone, tour, view, tasks, celebration, banner, menuOpen, reuseOpen]);

  /* ---------- reminders: home screen first, then notifications (per device) ---------- */
  const snoozeRemind = useCallback(() => { localStorage.setItem(REMIND_SNOOZE, String(Date.now() + 3 * 86400000)); setRemindSnoozed(true); }, []);
  const finishRemind = useCallback(() => { setRemindTour(false); setMenuOpen(false); snoozeRemind(); }, [snoozeRemind]);
  useEffect(() => {
    if (!pwa.ready || pwa.subscribed || !profile.tourDone || tour || remindTour || remindSnoozed || view !== "today" || celebration || banner || reuseOpen || delOpen) return;
    const t = setTimeout(() => setRemindTour(true), 1200);
    return () => clearTimeout(t);
  }, [pwa.ready, pwa.subscribed, profile.tourDone, tour, remindTour, remindSnoozed, view, celebration, banner, reuseOpen, delOpen]);
  const openMenu = () => setMenuOpen(true);
  const remindSteps: TourStep[] = !pwa.standalone
    ? [pwa.ios
      ? { target: "install", before: openMenu, title: "Get your reminders: step 1 of 2",
          text: <>Check-ins and reminders arrive as notifications, and on iPhone and iPad they only work from the Home Screen. Tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>. Then open Plan-it from there.</> }
      : { target: "install", before: openMenu, title: "Get your reminders: step 1 of 2",
          text: "Check-ins and reminders arrive as notifications, and those only work once Plan-it is on your home screen. If nothing happens, open your browser menu (⋮) and choose Install app.",
          action: { label: "Add to home screen", run: async () => showToast(await pwa.install()) } }]
    : [{ target: "notify", before: openMenu, title: "Get your reminders: step 2 of 2",
        text: pwa.blocked ? "Notifications are blocked for Plan-it. Allow them in your settings, then tap the button." : "Turn on notifications so check-ins and reminders reach you.",
        action: { label: "Turn on notifications", run: async () => showToast(await pwa.toggleNotifications().catch((e) => e.message)) } }];

  /* ---------- reuse ---------- */
  const favorites = useMemo(() => { const m = new Map<string, Task>(); tasks.forEach((t) => t.fav && m.set(t.title.toLowerCase(), t)); return [...m.values()]; }, [tasks]);
  const recents = useMemo(() => {
    const fav = new Set(favorites.map((t) => t.title.toLowerCase()));
    const hidden = new Set(profile.reuseHidden ?? []);
    const seen = new Map<string, Task>();
    [...tasks].sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0) || b.date.localeCompare(a.date)).forEach((t) => {
      const k = t.title.toLowerCase();
      if (!fav.has(k) && !hidden.has(k) && !seen.has(k) && seen.size < 8) seen.set(k, t);
    });
    return [...seen.values()];
  }, [tasks, favorites, profile.reuseHidden]);
  function applyReuse(t: Task) {
    setTitle(t.title); setPriority(t.priority);
    setCategory(profile.categories.includes(t.category) ? t.category : profile.categories[0] ?? "");
    setReuseOpen(false); titleRef.current?.focus();
  }
  /** Takes a task off the Reuse list. The task itself is untouched; adding a task with the same title brings it back. */
  function removeFromReuse(t: Task, fav: boolean) {
    const k = t.title.toLowerCase();
    // Unstar it (if it was a favorite) and hide the title from Recently used, so it leaves Reuse completely.
    const ids = fav ? tasks.filter((x) => x.fav && x.title.toLowerCase() === k).map((x) => x.id) : [];
    ids.forEach((id) => patch(id, { fav: false }));
    const before = profile.reuseHidden ?? [];
    saveProfile({ reuseHidden: [...before.filter((h) => h !== k), k].slice(-100) }).catch(() => showErr("Could not update Reuse. Try again."));
    showToast(`Removed "${t.title}" from Reuse`, { label: "Undo", fn: () => {
      ids.forEach((id) => patch(id, { fav: true }));
      saveProfile({ reuseHidden: before }).catch(() => {});
    } });
  }
  const reuseChip = (t: Task, fav: boolean) => (
    <span key={t.id} className="reuse-chip-wrap">
      <button className="reuse-chip" type="button" onClick={() => applyReuse(t)}>
        <span className="r-dot" style={{ background: catColor(t.category) }} />{t.title}{fav && <span className="r-star">★</span>}
      </button>
      <button className="reuse-x" type="button" aria-label={`Remove ${t.title} from Reuse`} title="Remove from Reuse" onClick={() => removeFromReuse(t, fav)}>×</button>
    </span>
  );

  /* ---------- rendering pieces ---------- */
  const hr = new Date().getHours();
  const greeting = `${hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening"}, ${profile.name}`;
  const dateLine = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const doneCount = viewTasks.filter((t) => t.done).length;
  const progMsg = !viewTasks.length ? "A clear page" : doneCount === viewTasks.length ? "All done. Rest well" : doneCount === 0 ? "Small steps count" : doneCount / viewTasks.length >= 0.5 ? "More than halfway" : "Nice start";
  const n = viewTasks.length;
  const progCount = view === "today" ? `${doneCount} of ${n} done` : view === "tomorrow" ? `${n} planned for tomorrow` : view === "done" ? `${n} crossed off recently` : `${n} saved for later`;
  const progPct = view === "today" && n ? Math.round((doneCount / n) * 100) : 0;

  function taskRow(t: Task, showCat: boolean, tier: Task[]) {
    const i = tier.findIndex((x) => x.id === t.id);
    const anchor = (k: string) => (!t.done && view === "today" ? { "data-tour": k } : {});
    return (
      <div className={"task" + (t.done ? " done" : "")} key={t.id}>
        <button className="check" title={t.done ? "Mark as not done" : "Mark as done"} aria-label={t.title} onClick={() => toggleDone(t)}>
          {t.done && (meta.checkIcon ? <svg><use href={`#${meta.checkIcon}`} /></svg> : meta.checkGlyph)}
        </button>
        <div className="t-body" tabIndex={-1}>
          <div className="t-title">{t.title}</div>
          {(t.priority !== "normal" || (view === "today" && t.date < today) || showCat || (!t.done && (t.movedCount ?? 0) >= 3)) && (
            <div className="t-meta">
              {!t.done && (t.movedCount ?? 0) >= 3 && <span className="tag stuck" title={`Moved ${t.movedCount} times`}>Stuck</span>}
              {t.priority === "high" && <span className="tag high">{t.dueTime ? `high · by ${fmtTime(t.dueTime)}` : "high"}</span>}
              {t.priority === "low" && <span className="tag low">low</span>}
              {view === "today" && t.date < today && <span className="tag early">from {fmtDate(t.date)}</span>}
              {showCat && <span className="tag cat" style={{ background: catColor(t.category) }}>{t.category}</span>}
            </div>
          )}
        </div>
        <div className="acts">
          {!t.done && tier.length > 1 && (<>
            <button className="act reorder" title="Move up" aria-label="Move up" disabled={i <= 0} onClick={() => moveTask(t, -1, tier)}>↑</button>
            <button className="act reorder" title="Move down" aria-label="Move down" disabled={i >= tier.length - 1} onClick={() => moveTask(t, 1, tier)}>↓</button>
          </>)}
          <button {...anchor("star")} className={"star" + (t.fav ? " on" : "")} title={t.fav ? "Remove from favorites" : "Save as a favorite task"} aria-label="Toggle favorite" onClick={() => patch(t.id, { fav: !t.fav })}>{t.fav ? "★" : "☆"}</button>
          {!t.done && view === "today" && <button {...anchor("move")} className="act" title="Move to tomorrow" aria-label="Move to tomorrow" onClick={() => patch(t.id, { date: tomorrow })}>↷</button>}
          <button {...anchor("delete")} className="act" title="Delete" aria-label="Delete task" onClick={() => removeTask(t)}>×</button>
        </div>
      </div>
    );
  }
  // reorder arrows only move a task within its own priority tier
  const tierOf = (t: Task, items: Task[]) => items.filter((x) => !x.done && x.priority === t.priority);

  function renderList() {
    if (!viewTasks.length) {
      const msg = view === "today" ? "Nothing on for today yet ♡" : view === "tomorrow" ? "Tomorrow is a blank page. Add a few things below." : view === "done" ? "Nothing crossed off yet. Finish a task and it will show up here." : "Nothing saved for later. Add a task with a future date.";
      return <div className="empty"><svg className="empty-bow" aria-hidden="true"><use href={`#${meta.icon}`} /></svg>{msg}</div>;
    }
    if (view === "done") {
      const keys = Array.from({ length: 7 }, (_, i) => addDays(-i));
      const byDay = new Map<string, Task[]>(keys.map((k) => [k, []]));
      let older = 0;
      for (const t of viewTasks) {
        const k = ymd(new Date(t.doneAt!));
        if (byDay.has(k)) byDay.get(k)!.push(t); else older++;
      }
      const days = keys.filter((k) => byDay.get(k)!.length);
      return (<>
        {!days.length && <div className="empty">Nothing crossed off in the last 7 days.</div>}
        {days.map((k) => {
          const items = byDay.get(k)!.sort((a, b) => b.doneAt! - a.doneAt!);
          const label = k === today ? "Today" : k === addDays(-1) ? "Yesterday" : fmtDate(k);
          return <div className="done-day" key={k}><div className="done-day-label">{label} · {items.length} done</div>{items.map((t) => taskRow(t, true, []))}</div>;
        })}
        {older > 0 && <div className="archived-note">{older} {older === 1 ? "task" : "tasks"} from before that {older === 1 ? "is" : "are"} archived, not deleted.</div>}
      </>);
    }
    if (view === "later") {
      return <>{[...new Set(viewTasks.map((t) => t.date))].sort().map((d) => {
        const items = viewTasks.filter((t) => t.date === d).sort(sortTasks);
        return <div className="group" key={d}><div className="g-head">{fmtDate(d)}</div>{items.map((t) => taskRow(t, true, tierOf(t, items)))}</div>;
      })}</>;
    }
    const used = [...new Set(viewTasks.map((t) => t.category))];
    const order = [...profile.categories.filter((c) => used.includes(c)), ...used.filter((c) => !profile.categories.includes(c))];
    return <>{order.map((c) => {
      const items = viewTasks.filter((t) => t.category === c).sort(sortTasks);
      return (
        <div className="group" key={c}>
          <div className="g-head"><span className="dot" style={{ background: catColor(c) }} />{c}<span className="g-count">{items.filter((t) => t.done).length}/{items.length}</span></div>
          {items.map((t) => taskRow(t, false, tierOf(t, items)))}
        </div>
      );
    })}</>;
  }

  const prioLabel = { low: "Low priority", normal: "Normal priority", high: "High priority" }[priority];

  return (
    <div className={"pl-win" + (tour ? " touring" : "")} id="win" data-theme={profile.theme}>
      <div className="card">
        <div className="lace" />
        <svg className="topbow" aria-hidden="true"><use href={`#${meta.icon}`} /></svg>
        <div className="confetti-layer" ref={confettiRef} style={{ zIndex: 45 }} />
        {tour && <Tour steps={TOUR_STEPS} onDone={finishTour} />}
        {remindTour && !tour && <Tour steps={remindSteps} onDone={finishRemind} skipLabel="Not now" />}
        {delOpen && (
          <div className="confirm-wrap" role="dialog" aria-modal="true" aria-labelledby="del-title">
            <form className="confirm" onSubmit={async (e) => {
              e.preventDefault(); setDelBusy(true); setDelErr("");
              const err = await onDeleteAccount(delPw);
              if (err) { setDelErr(err); setDelBusy(false); }
            }}>
              <p className="confirm-title" id="del-title">Delete your account?</p>
              <p className="confirm-text">This permanently removes your account, all your tasks and your settings. It cannot be undone.</p>
              <label className="confirm-label" htmlFor="del-pw">Enter your password to confirm</label>
              <input id="del-pw" type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoFocus required />
              {delErr && <p className="confirm-err">{delErr}</p>}
              <div className="confirm-actions">
                <button type="button" className="pill" onClick={() => setDelOpen(false)} disabled={delBusy}>Cancel</button>
                <button type="submit" className="pill solid danger" disabled={delBusy || !delPw}>{delBusy ? "Deleting..." : "Delete my account"}</button>
              </div>
            </form>
          </div>
        )}
        <div className={"celebrate" + (celebration ? " show" : "")}>
          <svg className="c-icon" aria-hidden="true"><use href={`#${meta.icon}`} /></svg>
          <p className="c-title">{celebration?.title}</p>
          <p className="c-sub">{celebration?.sub}</p>
          <button className="c-close" onClick={() => setCelebration(null)}>Keep going</button>
        </div>

        <div className="top">
          <span className="spark">{meta.spark}</span>
          <div className="menu-wrap" ref={menuRef}>
            <button data-tour="settings" className="x gear" title="Settings" aria-label="Settings" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>⚙</button>
            {menuOpen && (
              <div className="menu" role="menu">
                <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); onEditProfile(); }}>Edit profile</button>
                <button data-tour="notify" className="menu-item" role="menuitemcheckbox" aria-checked={pwa.subscribed}
                  onClick={async () => showToast(await pwa.toggleNotifications().catch((e) => e.message))}>
                  <span>Notifications: {pwa.subscribed ? "On" : "Off"}</span>
                  <span className={"menu-switch" + (pwa.subscribed ? " on" : "")} aria-hidden="true" />
                </button>
                {pwa.canInstall && (
                  <button data-tour="install" className="menu-item" role="menuitem" onClick={async () => { setMenuOpen(false); showToast(await pwa.install()); }}>Install app</button>
                )}
                <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); setReuseOpen(false); setView("today"); setTimeout(() => setTour(true), 300); }}>Show tips</button>
                <button className="menu-item" role="menuitem" onClick={() => { setMenuOpen(false); onSignOut(); }}>Sign out</button>
                <button className="menu-item danger" role="menuitem" onClick={() => { setMenuOpen(false); setDelPw(""); setDelErr(""); setDelOpen(true); }}>Delete account</button>
              </div>
            )}
          </div>
        </div>
        <header>
          <h1>{greeting}</h1>
          <p className="dateline">{dateLine}</p>
        </header>
        <p className="quote" role="button" tabIndex={0} title="Tap for another" onClick={newQuote} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && newQuote()}>{quote}</p>

        {banner && (
          <div className={"banner " + banner.type}>
            {banner.type === "reminder" ? (<>
              <div>⏰ {banner.text}</div>
              <div className="b-actions"><button className="pill solid" onClick={() => setBanner(null)}>Got it</button></div>
            </>) : unfinished.length ? (<>
              <div>It&apos;s time to plan tomorrow. {unfinished.length} {unfinished.length === 1 ? "task is" : "tasks are"} still open from today. Bring {unfinished.length === 1 ? "it" : "them"} along?</div>
              <div className="b-actions">
                <button className="pill solid" onClick={moveAllToTomorrow}>Move to tomorrow</button>
                <button className="pill" onClick={() => setBanner(null)}>Not now</button>
              </div>
            </>) : (<>
              <div>Everything&apos;s ticked off for today ♡ What&apos;s on for tomorrow?</div>
              <div className="b-actions"><button className="pill" onClick={() => { setBanner(null); titleRef.current?.focus(); }}>Start planning</button></div>
            </>)}
          </div>
        )}

        <section className="progress">
          <div className="prog-row"><span className="prog-count">{progCount}</span><span className="prog-msg">{view === "today" ? progMsg : ""}</span></div>
          <div className="bar"><div style={{ width: `${progPct}%` }} /></div>
        </section>

        <nav className="tabs">
          {(["today", "tomorrow", "later", "done"] as View[]).map((v) => (
            <button key={v} className={"tab" + (view === v ? " on" : "")} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </nav>

        <main>
          {view === "today" && stuck && (
            <div className="acct-card" role="status">
              <button className="acct-x" aria-label="Dismiss" onClick={() => { setTiming(null); dismissCard("stalled"); }}>×</button>
              <div className="acct-text">{stuck.title} has moved {stuck.movedCount} times. Do it today, give it a time, or let it go?</div>
              {timing?.id === stuck.id ? (
                <div className="b-actions">
                  <input type="time" aria-label="Due time" value={timing.time} onChange={(e) => setTiming({ id: stuck.id, time: e.target.value })} />
                  <button className="pill solid" disabled={!timing.time} onClick={() => {
                    patch(stuck.id, { date: today, priority: "high", dueTime: timing.time });
                    setTiming(null); dismissCard("stalled");
                    showToast(`Set for ${fmtTime(timing.time)} today`);
                  }}>Save time</button>
                  <button className="pill" onClick={() => setTiming(null)}>Back</button>
                </div>
              ) : (
                <div className="b-actions">
                  <button className="pill solid" onClick={() => { if (stuck.date !== today) patch(stuck.id, { date: today }); dismissCard("stalled"); }}>Do it today</button>
                  <button className="pill" onClick={() => setTiming({ id: stuck.id, time: stuck.dueTime ?? "" })}>Give it a time</button>
                  <button className="pill" onClick={() => { removeTask(stuck); dismissCard("stalled"); }}>Let it go</button>
                </div>
              )}
            </div>
          )}
          {view === "today" && !stuck && quiet && (
            <div className="acct-card" role="status">
              <button className="acct-x" aria-label="Dismiss" onClick={() => dismissCard("inactivity")}>×</button>
              <div className="acct-text">It&apos;s been a few days. Want to put today&apos;s top three down?</div>
              <div className="b-actions"><button className="pill solid" onClick={() => { dismissCard("inactivity"); titleRef.current?.focus(); }}>Add a task</button></div>
            </div>
          )}
          {renderList()}
        </main>

        <footer className="add">
          <div className={"toast" + (toast ? " show" : "")} role="status" aria-live="polite">
            {toast && !toast.action && <svg aria-hidden="true"><use href={`#${meta.icon}`} /></svg>}
            <span className="toast-text">{toast?.text}</span>
            {toast?.action && <button className="toast-action" onClick={() => { toast.action!.fn(); setToast(null); clearTimeout(toastTimer.current); }}>{toast.action.label}</button>}
          </div>
          <div className={"reuse-panel" + (reuseOpen ? " show" : "")}>
            <div className="reuse-head"><span className="reuse-title">Reuse a task</span><button className="reuse-close" aria-label="Close" onClick={() => setReuseOpen(false)}>×</button></div>
            <div>
              {!favorites.length && !recents.length && <div className="reuse-empty">Nothing saved yet. Star a task, or finish a few, and they will show up here.</div>}
              {favorites.length > 0 && (<><div className="reuse-sec-label">Favorites</div><div className="reuse-list">{favorites.map((t) => reuseChip(t, true))}</div></>)}
              {recents.length > 0 && (<><div className="reuse-sec-label">Recently used</div><div className="reuse-list">{recents.map((t) => reuseChip(t, false))}</div></>)}
            </div>
          </div>
          <div className="titlerow">
            <input type="text" id="titleIn" ref={titleRef} placeholder="Add a task ♡" maxLength={120} autoComplete="off" value={title}
              onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTask()} />
            <button data-tour="reuse" className="reuse-btn" type="button" title="Reuse a past task" onClick={() => setReuseOpen((o) => !o)}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 10a6 6 0 1 1 1.8 4.3M4 10V5m0 5h5" /></svg>Reuse
            </button>
          </div>
          <div className="row">
            <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {profile.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              {profile.categories.length < 5 && <option value={NEW_CAT}>＋ New category</option>}
            </select>
            {category === NEW_CAT && <input type="text" placeholder="New category" maxLength={24} autoFocus value={newCat} onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTask()} />}
            <input type="date" aria-label="Due date" min={today} value={date || defaultDate()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="row">
            <div className="prio-wrap">
              <button type="button" className="prio-btn" data-p={priority} onClick={() => setPrioOpen((o) => !o)}><span className="p-dot" /><span>{prioLabel}</span></button>
              <div className={"prio-pop" + (prioOpen ? " show" : "")}>
                {(["low", "normal", "high"] as const).map((p) => (
                  <button key={p} type="button" className="prio-opt" data-p={p} onClick={() => { setPriority(p); setPrioOpen(false); }}>
                    <span className="p-dot" />{p === "high" ? "High (needs a time)" : p[0].toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            {priority === "high" && <input type="time" aria-label="Due time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />}
            <button id="addBtn" onClick={addTask}>Add</button>
          </div>
          <p className="err">{formErr}</p>
        </footer>
      </div>
    </div>
  );
}
