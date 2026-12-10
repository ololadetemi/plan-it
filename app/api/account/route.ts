import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";
import { users, tasks, pushSubs, reminderLog } from "@/lib/db";
import { bad, requireUser } from "@/lib/api";
import { destroySession } from "@/lib/session";

/** Permanently deletes the signed-in account and everything stored for it. Needs the password. */
export async function DELETE(req: Request) {
  const a = await requireUser();
  if ("res" in a) return a.res;
  const b = await req.json().catch(() => ({}));
  const u = await (await users()).findOne({ _id: new ObjectId(a.uid) });
  if (!u) { await destroySession(); return bad("Account not found.", 404); }
  if (typeof b.password !== "string" || !(await bcrypt.compare(b.password, u.passwordHash))) return bad("That password is not right.", 403);
  await (await tasks()).deleteMany({ userId: a.uid });
  await (await pushSubs()).deleteMany({ userId: a.uid });
  await (await reminderLog()).deleteMany({ userId: a.uid });
  await (await users()).deleteOne({ _id: u._id });
  await destroySession();
  return Response.json({ ok: true });
}
