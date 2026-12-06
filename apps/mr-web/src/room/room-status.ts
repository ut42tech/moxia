import type { SummaryOutput, Vec3 } from '@moxia/protocol';
import type { MicState } from '../speech/mic-controller';
import type { RoomLink } from './room-link';
import type { Alignment } from './shared-space';

/** What the status view and panel show; built by the scene from the room link. */
export type StatusInput = {
  roomLabel: string;
  /** The welcome line once joined, an error if joining failed, null while waiting. */
  hello: string | Error | null;
  /** Names in the room, or null before the first list. */
  participants: string[] | null;
  /** null outside mixed reality. */
  alignment: Alignment | null;
  uuid: string | null;
  heads: { name: string; position: Vec3 }[];
  item: { position: Vec3; holderName: string | null } | null;
  /** null when there is no microphone controller (outside mixed reality it is off). */
  mic: MicState | null;
  /** Whether the headset gives real-world depth (spec 0007); null outside mixed reality. */
  depth: boolean | null;
  /** Captions shown now, the user's own included (spec 0005). */
  captions: { name: string; text: string }[];
  /** The latest summary's status (spec 0009), `none` before the first output. */
  summary: SummaryOutput['status'] | 'none';
  /** The user's window: centre, size and page, or null while hidden; absent prints no line. */
  window?: WindowStatus | null;
  /** The palm's button's centre, or null while hidden (spec 0010); absent prints no line. */
  palm?: Vec3 | readonly number[] | null;
  /**
   * The window's gallery page, its Share buttons' centres and, while it asks, the share
   * confirmation's buttons (spec 0011); absent prints no line.
   */
  gallery?: GalleryStatus | null;
  /** The panels shared into the room as this client shows them (spec 0011); absent prints no line. */
  panels?: PanelStatus[];
};

type Point = Vec3 | readonly number[];

/** The window's gallery page as drawn (spec 0011). */
export type GalleryStatus = {
  label: string;
  shares: Point[];
  asking?: { yes: Point; no: Point } | null;
};

/** A shared panel and its controls' centres in room coordinates, as drawn (spec 0011). */
export type PanelStatus = {
  itemId: string;
  position: Vec3 | readonly number[];
  delete: Vec3 | readonly number[];
  confirmDelete: Vec3 | readonly number[];
  cancel: Vec3 | readonly number[];
  bar: Vec3 | readonly number[];
  /** The resize handle at the frame's bottom-right corner. */
  resize: Vec3 | readonly number[];
  /** Its width in metres. */
  width: number;
  /** Whether its delete confirmation shows. */
  confirming: boolean;
};

/** Where the user's window is, how big, and which page it shows (spec 0010). */
export type WindowStatus = {
  position: Vec3 | readonly number[];
  widthM: number;
  heightM: number;
  page: string;
};

const LABELS: Record<Alignment, string> = {
  local: '同じ場所にいません',
  pending: '位置合わせ中',
  aligned: '共有空間で位置合わせ済み',
};

const at = (v: Vec3) => `(${v.map((n) => n.toFixed(2)).join(', ')})`;

/**
 * The status as lines of text (spec 0001: each headset shows its UUID and alignment). The
 * first three lines are the ones `e2e/src/rooms.ts` reads.
 */
export function statusLines(s: StatusInput): string[] {
  const hello =
    s.hello === null
      ? '… room hello'
      : s.hello instanceof Error
        ? `✗ room hello: ${String(s.hello)}`
        : `✓ room hello: ${s.hello}`;
  const space =
    s.alignment === null
      ? 'space: not in mixed reality'
      : `space: ${LABELS[s.alignment]} (${s.uuid ?? '-'})`;
  return [
    `room: ${s.roomLabel}`,
    hello,
    `participants: ${s.participants === null ? '…' : s.participants.join(', ')}`,
    space,
    ...(s.depth === null ? [] : [`depth: ${s.depth ? 'on' : 'off'}`]),
    ...s.heads.map((h) => `head: ${h.name} ${at(h.position)}`),
    ...(s.item === null
      ? []
      : [
          `object: ${at(s.item.position)} ${s.item.holderName === null ? 'free' : `held by ${s.item.holderName}`}`,
        ]),
    ...(s.mic === null ? [] : [`mic: ${s.mic}`]),
    ...s.captions.map((c) => `caption: ${c.name}: ${c.text}`),
    `summary: ${s.summary}`,
    ...(s.window === undefined
      ? []
      : [
          s.window === null
            ? 'window: hidden'
            : `window: ${at(s.window.position as Vec3)} ${s.window.widthM.toFixed(2)}×${s.window.heightM.toFixed(2)} ${s.window.page}`,
        ]),
    ...(s.palm === undefined
      ? []
      : [s.palm === null ? 'palm button: hidden' : `palm button: ${at(s.palm as Vec3)}`]),
    ...(s.gallery === undefined || s.gallery === null
      ? []
      : [
          `gallery: ${s.gallery.label}` +
            s.gallery.shares.map((p, i) => ` share-${i} ${at(p as Vec3)}`).join('') +
            (s.gallery.asking
              ? ` share-yes ${at(s.gallery.asking.yes as Vec3)} share-no ${at(s.gallery.asking.no as Vec3)}`
              : ''),
        ]),
    ...(s.panels === undefined
      ? []
      : s.panels.length === 0
        ? ['panels: none']
        : s.panels.map(
            (p) =>
              `panel: ${p.itemId.slice(0, 8)} ${at(p.position as Vec3)} delete ${at(p.delete as Vec3)} confirm-delete ${at(p.confirmDelete as Vec3)} cancel ${at(p.cancel as Vec3)} bar ${at(p.bar as Vec3)} resize ${at(p.resize as Vec3)} width ${p.width.toFixed(2)} asking ${p.confirming ? 'yes' : 'no'}`,
          )),
  ];
}

/** The status of `link` for display; the room label comes from the room list. */
export function linkStatus(
  link: Pick<
    RoomLink,
    | 'hello'
    | 'participants'
    | 'alignment'
    | 'uuid'
    | 'heads'
    | 'item'
    | 'nameOf'
    | 'captions'
    | 'outputs'
  >,
  roomLabel: string,
  mic: MicState | null = null,
  depth: boolean | null = null,
): StatusInput {
  return {
    roomLabel,
    hello: link.hello,
    participants: link.participants?.map((p) => p.name) ?? null,
    alignment: link.alignment,
    uuid: link.uuid,
    heads: [...link.heads].map(([id, pose]) => ({
      name: link.nameOf(id),
      position: pose.position,
    })),
    item:
      link.item === null
        ? null
        : {
            position: link.item.position,
            holderName: link.item.heldBy === null ? null : link.nameOf(link.item.heldBy),
          },
    mic,
    depth,
    captions: link.captions
      .all()
      .map(({ connectionId, text }) => ({ name: link.nameOf(connectionId), text })),
    summary: link.outputs.latest?.status ?? 'none',
  };
}

const PANEL_MIC: Record<MicState, string> = {
  on: 'MIC ON',
  off: 'MIC OFF - press to turn on',
  unavailable: 'MIC UNAVAILABLE',
};

const PANEL_STATES: Record<Alignment, string> = {
  local: 'NOT CO-LOCATED',
  pending: 'ALIGNING',
  aligned: 'ALIGNED (shared)',
};

/**
 * The user window's Status page text (spec 0010). ASCII only: UIKit's font has no Japanese
 * glyphs, so it shows the state, the UUID and a head count; the names are on the page's
 * status view.
 */
export function panelText(s: StatusInput): {
  state: string;
  uuid: string;
  people: string;
  mic: string;
  depth: string;
} {
  return {
    mic: s.mic === null ? 'MIC -' : PANEL_MIC[s.mic],
    depth: s.depth === null ? 'DEPTH -' : s.depth ? 'DEPTH ON' : 'DEPTH OFF',
    state: s.alignment === null ? 'NOT IN MR' : PANEL_STATES[s.alignment],
    uuid: `space ${s.uuid ?? '-'}`,
    people:
      s.hello instanceof Error
        ? 'disconnected'
        : s.participants === null
          ? 'joining...'
          : `${s.participants.length} in room`,
  };
}
