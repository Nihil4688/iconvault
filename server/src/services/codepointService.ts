import type { Types } from "mongoose";
import { BadRequestError, ConflictError } from "../lib/errors.js";
import { withProjectIconWriteLock } from "../lib/quotas.js";
import { isFontCodepoint } from "../lib/codepoint.js";
import Icon from "../models/Icon.js";
import Project from "../models/Project.js";

const FIRST_CODEPOINT = 0xe000;
const LAST_CODEPOINT = 0xf8ff;
// Temporary values while renumbering: six hex digits (100000 and up), above anything a font can hold, so they never clash with a real one.
const TEMPORARY_BASE = 0x100000;

// Atomically reserves a range of upload codepoints. Manual edits never advance this counter.
export async function allocateCodepointRange(projectId: Types.ObjectId, count: number): Promise<string[] | null> {
  if (!Number.isInteger(count) || count < 1) throw new RangeError("Codepoint count must be a positive integer.");
  const project = await Project.findById(projectId).select({ uploadCodepointHighWatermark: 1, startCodepoint: 1 }).lean();
  if (!project) throw new ConflictError("The project is no longer available.");

  // Seed legacy projects from the most recently created icon, rather than the numerically largest codepoint: users may have edited older icons by hand.
  if (project.uploadCodepointHighWatermark == null) {
    const icons = await Icon.find({ projectId }).select({ codepoint: 1 }).sort({ createdAt: -1, _id: -1 }).lean();
    const lastAssigned = icons.find((icon) => icon.codepoint && isFontCodepoint(icon.codepoint))?.codepoint;
    const start = Number.parseInt(project.startCodepoint ?? "E001", 16);
    const initial = lastAssigned ? Number.parseInt(lastAssigned, 16) : (isFontCodepoint(project.startCodepoint ?? "") ? start : FIRST_CODEPOINT + 1) - 1;
    await Project.updateOne({ _id: projectId, $or: [{ uploadCodepointHighWatermark: { $exists: false } }, { uploadCodepointHighWatermark: null }] }, { $max: { uploadCodepointHighWatermark: initial } });
  }

  const updated = await Project.findOneAndUpdate(
    { _id: projectId, uploadCodepointHighWatermark: { $lte: LAST_CODEPOINT - count } },
    { $inc: { uploadCodepointHighWatermark: count } },
    { returnDocument: "after" },
  ).select({ uploadCodepointHighWatermark: 1 }).lean();
  const reserved = updated?.uploadCodepointHighWatermark;
  if (reserved == null) return null;
  return Array.from({ length: count }, (_, index) => (reserved - count + index + 1).toString(16).toUpperCase().padStart(4, "0"));
}

// Atomically reserves the next upload codepoint.
export async function allocateNextCodepoint(projectId: Types.ObjectId): Promise<string> {
  const [codepoint] = await allocateCodepointRange(projectId, 1) ?? [];
  if (!codepoint) throw new ConflictError("The Private Use Area has no new characters left. Manually edit an icon codepoint to reuse a character.");
  return codepoint;
}

// Moves a library's Unicode values to begin at `startHex`: every icon that has a value is renumbered in its current order with no gaps (start, start+1, ...), icons in the trash after the active ones so a restore never clashes. Icons without a value keep none. The upload counter continues after the last one, and the starting point is saved.
// Without transactions, the icons first get temporary values above the font range that keep their order, then their final ones; if anything stops halfway, running it again finishes the job.
export async function changeStartCodepoint(projectId: Types.ObjectId, startHex: string): Promise<{ startCodepoint: string; renumbered: number }> {
  const start = Number.parseInt(startHex, 16);
  if (!/^[0-9A-F]{4}$/.test(startHex) || !isFontCodepoint(startHex)) throw new BadRequestError("The starting point must be 4 hex digits from E000 to F8FF, for example E001.");
  return withProjectIconWriteLock(projectId, async () => {
    const rows = await Icon.find({ projectId, codepoint: { $type: "string" } }).select({ codepoint: 1, deletedAt: 1, createdAt: 1 }).lean();
    const order = (row: (typeof rows)[number]) => Number.parseInt(row.codepoint as string, 16);
    rows.sort((a, b) => Number(a.deletedAt !== null) - Number(b.deletedAt !== null) || order(a) - order(b) || a.createdAt.getTime() - b.createdAt.getTime() || String(a._id).localeCompare(String(b._id)));
    if (start + rows.length - 1 > LAST_CODEPOINT) {
      throw new BadRequestError(`This library has ${rows.length} icons with a Unicode value, so from ${startHex} they would go past F8FF. Choose ${(LAST_CODEPOINT - rows.length + 1).toString(16).toUpperCase()} or lower.`);
    }
    const hex = (value: number) => value.toString(16).toUpperCase().padStart(4, "0");
    if (rows.length > 0) {
      await Icon.bulkWrite(rows.map((row, index) => ({ updateOne: { filter: { _id: row._id }, update: { $set: { codepoint: (TEMPORARY_BASE + index).toString(16).toUpperCase() } } } })), { ordered: true });
      await Icon.bulkWrite(rows.map((row, index) => ({ updateOne: { filter: { _id: row._id }, update: { $set: { codepoint: hex(start + index) } } } })), { ordered: true });
    }
    await Project.updateOne({ _id: projectId }, { $set: { startCodepoint: startHex, uploadCodepointHighWatermark: start + rows.length - 1 } });
    return { startCodepoint: startHex, renumbered: rows.length };
  });
}
