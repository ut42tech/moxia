import { SRGBColorSpace, type Texture, TextureLoader } from 'three';

type State = { texture: Texture } | 'loading' | 'failed';

/**
 * The gallery's pictures as textures for UIKit (spec 0011): plain textures, not drawn HTML,
 * so the Images page shows them without the `html-in-canvas` feature. Each picture is loaded
 * once; `changed` is called when one arrives, and a failed one is tried again when next asked.
 */
export class Thumbnails {
  private readonly states = new Map<string, State>();

  constructor(
    private readonly url: (imageId: string) => Promise<string>,
    private readonly load: (url: string) => Promise<Texture> = loadTexture,
    private readonly changed: () => void = () => {},
  ) {}

  /** The picture's texture, or null while it loads (asking starts the load). */
  get(imageId: string): Texture | null {
    const state = this.states.get(imageId);
    if (state !== undefined && state !== 'failed')
      return state === 'loading' ? null : state.texture;
    this.states.set(imageId, 'loading');
    this.url(imageId)
      .then((url) => this.load(url))
      .then(
        (texture) => {
          this.states.set(imageId, { texture });
          this.changed();
        },
        (error: unknown) => {
          this.states.set(imageId, 'failed');
          console.error('could not load a picture', imageId, error);
        },
      );
    return null;
  }

  dispose(): void {
    for (const state of this.states.values()) {
      if (typeof state === 'object') state.texture.dispose();
    }
    this.states.clear();
  }
}

async function loadTexture(url: string): Promise<Texture> {
  const texture = await new TextureLoader().loadAsync(url);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
