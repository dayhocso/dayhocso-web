// Nhóm Miễn phí: mở bài đầu tiên của mỗi chuyên đề. Tệp bài giảng là tệp tĩnh nên đây là giới hạn ở giao diện.
import { courseAsSubject } from "./courses.js";
import { listDbLessons, listDbTopics, mergeSubject } from "./lessons.js";
export const isFree = p => !!p && p.role === "free";
export const openIds = topics => new Set(topics.map(t => t.lessons.find(l => l.status !== "draft")).filter(Boolean).map(l => l.id));
export async function lessonLocked(ctx, subjectId, lessonId) {
  if (!isFree(ctx.profile)) return false;
  const [s, ls, ts] = await Promise.all([courseAsSubject(subjectId), listDbLessons(ctx, subjectId).catch(() => []), listDbTopics(subjectId).catch(() => [])]);
  return !s || !openIds(mergeSubject(s, ts, ls)).has(lessonId);
}
