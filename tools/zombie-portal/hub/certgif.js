// Certificate of Death as a GIF, for Zombies that move: the certificate stays still and only the portrait plays.
import { drawCertificate, PORTRAIT, CERT_SCALE } from "./cert.js?v=11";
import { animateGIF } from "./collage.js?v=13";

export async function makeCertificateGIF(z, onProgress = () => {}) {
  const sheet = document.createElement("canvas");
  await drawCertificate(sheet, z);
  const W = sheet.width, H = sheet.height;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(sheet, 0, 0);
  const t = 64 * CERT_SCALE;
  return animateGIF(ctx, W, H, [{ z, x: PORTRAIT[0] * CERT_SCALE, y: PORTRAIT[1] * CERT_SCALE, t }], onProgress);
}
