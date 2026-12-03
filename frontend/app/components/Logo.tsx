import Image from "next/image";

/** The RentRadar pin: a radar in a map pin. `light` is the cream version for the green header. */
/** `detail`: "full" for big uses, "mid" (no radar rings) for 24–64 px, "small" (no signal arcs) for 16–24 px. */
export default function Logo({ size = 32, light = false, detail = "mid" }: { size?: number; light?: boolean; detail?: "full" | "mid" | "small" }) {
  const file = `${detail === "full" ? "mark" : `mark-${detail}`}${light ? "-rev" : ""}`;
  return <Image src={`/brand/${file}.svg`} width={size} height={size} alt="" aria-hidden="true" priority />;
}
