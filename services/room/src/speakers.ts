/**
 * The display names of the people who joined this room, by user id, in the Room DO's
 * storage. Display names are public in the room; the log (`moxia-room`) keeps only ids, so
 * this is how a transcript tells who said what.
 */
export class Speakers {
  constructor(private readonly storage: DurableObjectStorage) {}

  async remember(userId: string, name: string): Promise<void> {
    await this.storage.put(key(userId), name);
  }

  /** Null for someone who never joined this room. */
  async nameOf(userId: string): Promise<string | null> {
    return (await this.storage.get<string>(key(userId))) ?? null;
  }
}

const key = (userId: string) => `speaker:${userId}`;
