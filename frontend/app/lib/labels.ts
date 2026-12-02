/** Romanian labels for URL filter values (shared by filters and chips). */
export const OFFER_LABEL: Record<string, string> = { vanzare: "Cumpăr", chirie: "Chirie lunară", zi: "Chirie pe zi" };
export const KIND_LABEL: Record<string, string> = {
  apartament: "Apartament", camera: "Cameră", case: "Case", casa: "Casă", duplex: "Duplex", townhouse: "Townhouse",
};
export const HOUSE_URL_KINDS = ["case", "casa", "duplex", "townhouse"];
export const APT_URL_KINDS = ["apartament", "camera"];
export const SORT_LABEL: Record<string, string> = {
  noi: "Cele mai noi", pret_asc: "Preț crescător", pret_desc: "Preț descrescător", pret_mp: "€/m² crescător",
  reducere: "Cea mai mare reducere", scadere: "Scădere recentă de preț", mp_desc: "Suprafață mare", teren: "Teren mare",
};
export const FOND_LABEL: Record<string, string> = { nou: "Construcție nouă", secundar: "Secundar" };

/** Params that only make sense for apartments / for houses. */
export const APT_ONLY = ["camere", "etaj_min", "etaj_max", "nu_primul", "nu_ultimul", "fond"];
export const HOUSE_ONLY = ["teren_min", "teren_max", "nivele"];
