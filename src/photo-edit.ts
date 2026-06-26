// Compose a card-ready image from ONE product photo (the Rowen "two-photo" look):
//   • background = the WHOLE photo (not cropped/zoomed — shown as is), in black &
//     white, sharp & untouched (model / hand / scene all kept)
//   • inset      = a COLOUR crop of the product IN ITS REAL SETTING (background not
//     changed), centred on the product so the white frame is balanced on all sides
// Returns the inset rectangle as `frame` so the template draws the white border +
// dots + ⤢/✕ icons exactly around it.
import { $ } from "bun";
import { resolve, dirname, join } from "node:path";
import { existsSync } from "node:fs";

const REMBG = resolve(import.meta.dir, "..", ".venv", "bin", "rembg");
export const CARD_W = 1080;
export const CARD_H = 1350;

// max inset size; the colour crop is scaled to fit this, keeping its own aspect ratio
const MAX_W = 662, MAX_H = 900;
const B = 16;             // FIXED gap (px) between product and frame, same on all 4 sides
const BG_PAD = "#e9e7e3"; // letterbox fill behind the (uncropped) B&W photo

export type Frame = { x: number; y: number; w: number; h: number }; // fractions of the canvas

/** Is the rembg CLI available? */
export function rembgReady(): boolean {
  return existsSync(REMBG);
}

/**
 * Build the composited card image at `out` (1080×1350 PNG).
 * Returns { applied, frame } — `frame` is the inset rectangle to draw the border around.
 */
export async function composeCard(src: string, out: string): Promise<{ applied: boolean; frame?: Frame }> {
  const color = join(dirname(out), ".cc-color.png");
  const bw    = join(dirname(out), ".cc-bw.png");
  const cut   = join(dirname(out), ".cc-cut.png");
  const mask  = join(dirname(out), ".cc-mask.png");
  const crop  = join(dirname(out), ".cc-crop.png");
  const inset = join(dirname(out), ".cc-inset.png");
  try {
    // whole photo, NOT cropped — fit inside the card and letterbox-pad to size
    await $`convert ${src} -resize ${CARD_W}x${CARD_H} -background ${BG_PAD} -gravity center -extent ${CARD_W}x${CARD_H} ${color}`.quiet();

    // background: that whole photo, black & white, sharp, slight lift (airy)
    await $`convert ${color} -modulate 105,0 -brightness-contrast 4x-3 ${bw}`.quiet();

    // locate the product, then build a crop with a FIXED, uniform gap B on all sides
    let cw = 0, ch = 0, ox = 0, oy = 0, sw = 0, sh = 0;
    let found = false;
    if (rembgReady()) {
      await $`${REMBG} i ${color} ${cut}`.quiet();
      await $`convert ${cut} -alpha extract ${mask}`.quiet();
      const at = (await $`identify -format "%@" ${mask}`.quiet().text()).trim();
      const m = at.match(/(\d+)x(\d+)\+(\d+)\+(\d+)/);
      if (m && +m[1]! * +m[2]! > CARD_W * CARD_H * 0.02) found = true;
      if (found) {
        const W = +m![1]!, H = +m![2]!, X = +m![3]!, Y = +m![4]!;
        // scale the product to hero size, leaving room for the B gap on each side
        const scale = Math.min((MAX_W - 2 * B) / W, (MAX_H - 2 * B) / H, 1.8);
        sw = Math.round(W * scale) + 2 * B;
        sh = Math.round(H * scale) + 2 * B;
        // source crop centred on the product with the SAME margin all round; out-of-photo
        // area is filled by extending the edge (background, never white)
        const srcM = Math.round(B / scale);
        cw = W + 2 * srcM; ch = H + 2 * srcM;
        ox = X - srcM; oy = Y - srcM;
      }
    }
    if (!found) {
      // fallback: a centred colour crop of the photo
      cw = Math.round(CARD_W * 0.7); ch = Math.round(CARD_H * 0.6);
      ox = Math.round((CARD_W - cw) / 2); oy = Math.round((CARD_H - ch) / 2);
      const scale = Math.min(MAX_W / cw, MAX_H / ch, 1.8);
      sw = Math.round(cw * scale); sh = Math.round(ch * scale);
    }

    // colour crop (REAL background kept, edge-extended if it runs past the photo), scaled
    const geo = `${cw}x${ch}${ox >= 0 ? "+" : ""}${ox}${oy >= 0 ? "+" : ""}${oy}`;
    await $`convert ${color} -virtual-pixel edge -define distort:viewport=${geo} -distort SRT 0 +repage ${crop}`.quiet();
    await $`convert ${crop} -resize ${sw}x${sh}! ${inset}`.quiet();

    // place the colour inset over the B&W background
    const px = Math.round((CARD_W - sw) / 2);
    const py = Math.max(150, Math.round((1180 - sh) / 2)); // centred in the upper area
    await $`convert ${bw} ${inset} -geometry +${px}+${py} -composite ${out}`.quiet();

    const frame: Frame = { x: px / CARD_W, y: py / CARD_H, w: sw / CARD_W, h: sh / CARD_H };
    return { applied: true, frame };
  } catch (e) {
    console.error("composeCard failed, using B&W cover:", e);
    await $`convert ${src} -resize ${CARD_W}x${CARD_H} -background ${BG_PAD} -gravity center -extent ${CARD_W}x${CARD_H} -modulate 105,0 ${out}`.quiet().nothrow();
    return { applied: false };
  } finally {
    await $`rm -f ${color} ${bw} ${cut} ${mask} ${crop} ${inset}`.quiet().nothrow();
  }
}
