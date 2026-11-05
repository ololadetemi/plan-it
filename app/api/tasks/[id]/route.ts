import { tasks } from "@/lib/db";
import { bad, cleanTask, requireUser, touchActivity } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const a = await requireUser();
  if ("res" in a) return a.res;
  const { id } = await params;
  const c = cleanTask(await req.json().catch(() => ({})), true);
  if ("error" in c) return bad(c.error);
  const col = await tasks();
  const cur = await col.findOne({ _id: id, userId: a.uid });
  if (!cur) return bad("Task not found.", 404);
  const set: Record<string, unknown> = { ...c.ok, updatedAt: new Date() };
  const update: Record<string, unknown> = { $set: set };
  if (c.ok.done === true) set.movedCount = 0;                                   // finishing a task resets the count
  else if (typeof c.ok.date === "string" && c.ok.date > cur.date) update.$inc = { movedCount: 1 }; // moved to a later day
  const r = await col.findOneAndUpdate({ _id: id, userId: a.uid }, update, { returnDocument: "after" });
  if (!r) return bad("Task not found.", 404);
  if (c.ok.done === true && !cur.done) await touchActivity(a.uid);
  const { userId, _id, ...rest } = r;
  return Response.json({ ...rest, id: _id });
}

export async function DELETE(_: Request, { params }: Ctx) {
  const a = await requireUser();
  if ("res" in a) return a.res;
  const { id } = await params;
  const r = await (await tasks()).deleteOne({ _id: id, userId: a.uid });
  if (!r.deletedCount) return bad("Task not found.", 404);
  return Response.json({ ok: true });
}
