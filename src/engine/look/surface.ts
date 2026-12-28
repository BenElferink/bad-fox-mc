// What a mesh is made of, independent of the look: every piece of the game world and the lab's kit is tagged with a
// Surface (mesh.userData.surface), and a look (Sunlit in the game; Grit, Toy and Ink in the lab) turns surfaces into
// its own materials. Texture UVs are in metres, so a texture's `tile` (metres per repeat) is the same on every piece.
import type * as THREE from 'three/webgpu';

export interface Surface {
  /** unique per corner: materials are cached by it */
  key: string;
  /** base colour: the whole look in the flat styles, a tint on the texture in Grit (default white) */
  color: string;
  /** Poly Haven texture id (Grit only) and metres per repeat */
  tex?: string;
  tile?: number;
  tint?: string;
  /** keep `color` as the colour and take only the texture's grain (its light and dark over its own average) */
  grain?: boolean;
  /** a road deck whose vertex colour is dust lying on it (rgb) and how much (alpha), blended in drifts */
  dust?: boolean;
  rough?: number;
  metal?: number;
  /** emissive colour and intensity (signs, lit windows, lamps) */
  glow?: string;
  glowI?: number;
  /** a canvas texture every style shows (signs, stripes) */
  map?: THREE.Texture;
  /** Grit and Sunlit: a canvas detail map (plate seams, weld lines, rust streaks) multiplied into the colour; the flat
   * styles leave it out. Its UVs are in metres, like the boxes'. */
  detail?: THREE.Texture;
  glass?: boolean;
  water?: boolean;
  /** no shadow casting (decals, glass, water) */
  flat?: boolean;
  /** the map's alpha cuts the shape out (leaves): alpha-tested, two-sided, not blended */
  cut?: boolean;
  /** a plant (hedge, verge, cactus): Sunlit gives it Toy's greens, as it does leaves and terrain */
  veg?: boolean;
  /** the geometry carries vertex colours (terrain) */
  vcol?: boolean;
  /** a soft, blended bank of mist (map alpha × opacity), unlit, no depth writes */
  mist?: boolean;
  opacity?: number;
  /** vertex-coloured terrain: rock strata (three colours) painted up its steep faces */
  strata?: [string, string, string];
  /** ground that blends up to four scanned textures (Poly Haven ids, metres per repeat) by its vertex attribute
   * `splat` (one weight per texture; what's left shows the vertex colour alone). Each texture adds its grain and
   * pattern; the vertex colour keeps the colour. */
  splat?: { tex: string; tile: number }[];
  /** Grit: how much weathering (rising damp, streaks under sills, soot) to add to the texture, 0..1 */
  grime?: number;
}
