import type { Currency } from "../config/currency.js";

export type Listing = {
  id?: number;
  id_extern: string;
  offer_type: string;
  title: string;
  /** Price in EUR, derived from price_original + currency. */
  price: number;
  price_original: number;
  currency: Currency;
  zone: string;
  city: string;
  street: string;
  houseNumber: string;
  m2: number;
  rooms: number;
  floor: number;
  housing_type: string;
  property_kind: "apartment" | "room";
};
