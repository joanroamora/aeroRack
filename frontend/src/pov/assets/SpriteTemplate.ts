import { TextureTemplate } from "./TextureTemplate"

/**
 * Abstract base template for transparent-background 16-bit billboards / sprites.
 * Zero pixels (`0x00000000`) are treated as transparent by the DoomRenderer.
 */
export abstract class SpriteTemplate extends TextureTemplate {
  constructor(width: number, height: number) {
    super(width, height)
  }
}
