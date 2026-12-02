import type { RoomSummary } from '@moxia/protocol';

/**
 * How a room is named on screen: its title, or, until it has one, when it was created in
 * the viewer's time zone (e.g. 「12月2日 14:30」). The default title is never stored (spec 0002).
 */
export function roomLabel(room: RoomSummary, timeZone?: string): string {
  if (room.title !== null) return room.title;
  const parts = new Intl.DateTimeFormat('ja-JP', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(room.createdAt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('month')}月${part('day')}日 ${part('hour')}:${part('minute')}`;
}
