const BASE = "https://i.simpalsmedia.com/999.md/BoardImages";
const SIZES = { small: "320x240", large: "900x900" } as const;

/** 999.md photo URL for a stored file name, or null when there is none. */
export function photoUrl(file: string | null | undefined, size: keyof typeof SIZES): string | null {
  if (!file || !/^[\w-]+\.(jpe?g|png|webp)$/i.test(file)) return null;
  return `${BASE}/${SIZES[size]}/${file}`;
}
