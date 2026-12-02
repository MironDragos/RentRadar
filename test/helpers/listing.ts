import type { Listing } from "../../src/types/listing.js";

let counter = 0;

/** A valid Listing; override any field. */
export function makeListing(overrides: Partial<Listing> = {}): Listing {
  counter++;
  return {
    id_extern: `t${counter}`,
    offer_type: "Vând",
    title: "Apartament cu 2 camere, 60 m², 3 etaj",
    price: 100000,
    price_original: 100000,
    currency: "EUR",
    zone: "Botanica",
    city: "Chișinău",
    street: "cuza voda",
    houseNumber: "14",
    m2: 60,
    rooms: 2,
    floor: 3,
    housing_type: "Secundar",
    property_kind: "apartment",
    land_area: null,
    levels: null,
    images: [],
    lat: null,
    lon: null,
    total_floors: null,
    posted_at: null,
    ...overrides,
  };
}
