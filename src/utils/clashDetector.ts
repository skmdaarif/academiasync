import { TimeSlot, Course } from '../types';

export interface SlotClashInfo {
  slot: TimeSlot;
  clashingSlot: TimeSlot;
  clashingCourseName: string;
  clashingCourseCode: string;
  message: string;
}

/**
 * Converts "HH:MM" (24h) to minutes from midnight
 */
export function timeStringToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Checks if two time intervals [startA, endA) and [startB, endB) overlap
 */
export function doIntervalsOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  const a1 = timeStringToMinutes(startA);
  const a2 = timeStringToMinutes(endA);
  const b1 = timeStringToMinutes(startB);
  const b2 = timeStringToMinutes(endB);

  return a1 < b2 && a2 > b1;
}

/**
 * Finds all overlapping slot pairs within a timetable
 */
export function detectAllClashes(slots: TimeSlot[], courses: Course[]): Map<string, SlotClashInfo[]> {
  const clashMap = new Map<string, SlotClashInfo[]>();
  const courseMap = new Map(courses.map((c) => [c.id, c]));

  // Group slots by Day and Semester
  const grouped = new Map<string, TimeSlot[]>();
  for (const s of slots) {
    const key = `${s.semesterNumber || 1}_${s.day}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(s);
  }

  for (const daySlots of grouped.values()) {
    for (let i = 0; i < daySlots.length; i++) {
      for (let j = i + 1; j < daySlots.length; j++) {
        const slotA = daySlots[i];
        const slotB = daySlots[j];

        // If recurrence or batch prevents actual overlap, skip if different batches
        if (slotA.batch && slotB.batch && slotA.batch !== slotB.batch) {
          continue;
        }

        if (doIntervalsOverlap(slotA.startTime, slotA.endTime, slotB.startTime, slotB.endTime)) {
          const courseA = courseMap.get(slotA.courseId);
          const courseB = courseMap.get(slotB.courseId);

          const clashForA: SlotClashInfo = {
            slot: slotA,
            clashingSlot: slotB,
            clashingCourseName: courseB?.name || 'Class',
            clashingCourseCode: courseB?.code || 'Slot',
            message: `Overlaps with ${courseB?.code || 'class'} (${slotB.startTime} - ${slotB.endTime})`,
          };

          const clashForB: SlotClashInfo = {
            slot: slotB,
            clashingSlot: slotA,
            clashingCourseName: courseA?.name || 'Class',
            clashingCourseCode: courseA?.code || 'Slot',
            message: `Overlaps with ${courseA?.code || 'class'} (${slotA.startTime} - ${slotA.endTime})`,
          };

          if (!clashMap.has(slotA.id)) clashMap.set(slotA.id, []);
          if (!clashMap.has(slotB.id)) clashMap.set(slotB.id, []);

          clashMap.get(slotA.id)!.push(clashForA);
          clashMap.get(slotB.id)!.push(clashForB);
        }
      }
    }
  }

  return clashMap;
}

/**
 * Tests if a proposed new or edited slot clashes with any existing slots
 */
export function checkNewSlotClash(
  candidate: { 
    day: string; 
    startTime: string; 
    endTime: string; 
    batch?: string; 
    semesterNumber?: number; 
    id?: string;
    recurrence?: string;
    isOneOff?: boolean;
    specificDate?: string;
  },
  existingSlots: TimeSlot[],
  courses: Course[]
): SlotClashInfo | null {
  const courseMap = new Map(courses.map((c) => [c.id, c]));

  for (const s of existingSlots) {
    if (candidate.id && s.id === candidate.id) continue;
    if (s.day !== candidate.day) continue;
    if ((s.semesterNumber || 1) !== (candidate.semesterNumber || 1)) continue;

    if (candidate.batch && s.batch && candidate.batch !== s.batch) {
      continue;
    }

    if (doIntervalsOverlap(candidate.startTime, candidate.endTime, s.startTime, s.endTime)) {
      const course = courseMap.get(s.courseId);
      return {
        slot: s,
        clashingSlot: s,
        clashingCourseName: course?.name || 'Class',
        clashingCourseCode: course?.code || 'Slot',
        message: `Overlaps with ${course?.code || 'class'} on ${s.day} (${s.startTime} - ${s.endTime})`,
      };
    }
  }

  return null;
}
