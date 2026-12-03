import { z } from "zod";

export const DISPLAY_FONTS = ["Arial", "Georgia", "Verdana", "Tahoma", "Trebuchet MS", "Courier New"] as const;
export const DEFAULT_DISPLAY_LIMITS = { maxImages: 10, maxImageBytes: 2 * 1024 * 1024 } as const;

export function safeDisplayLink(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !!url.hostname;
  } catch { return false; }
}

const fraction = z.number().finite().min(0).max(1);
export const digitalDisplaySchema = z.object({
  id: z.string().uuid(),
  mediaId: z.string().uuid(),
  surfaceId: z.string().min(1).max(120),
  position: z.object({x: fraction, y: fraction}).strict(),
  width: z.number().finite().min(0.01).max(1),
  height: z.number().finite().min(0.01).max(1),
  rotation: z.number().finite().min(-180).max(180),
  text: z.string().max(500),
  font: z.enum(DISPLAY_FONTS),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  fontSize: z.number().int().min(8).max(96),
  alignment: z.enum(["left","center","right"]),
  href: z.string().max(2048).refine(safeDisplayLink, "Use an HTTPS website address").nullable(),
  hotspots: z.array(z.object({
    x: fraction, y: fraction,
    width: z.number().finite().positive().max(1),
    height: z.number().finite().positive().max(1),
    href: z.string().max(2048).refine(safeDisplayLink),
    label: z.string().min(1).max(120)
  }).strict().refine(h => h.x+h.width<=1 && h.y+h.height<=1)).max(10)
}).strict().refine(d => d.position.x+d.width<=1 && d.position.y+d.height<=1, "Display must fit its surface");

export type DigitalDisplay = z.infer<typeof digitalDisplaySchema>;
export const digitalDisplaysSchema = z.array(digitalDisplaySchema).max(DEFAULT_DISPLAY_LIMITS.maxImages);
// Media ownership, byte limits and moderation must be checked server-side before publication.
// A valid URL is not evidence that its destination is safe.
