-- 000_baseline.sql
-- Production schema (Supabase, Postgres 17.6) dumped on 2026-12-02 with:
--   pg_dump --schema-only --schema=public --no-owner --no-privileges
-- Removed Supabase-only parts: \restrict lines, CREATE SCHEMA public, rls_auto_enable() event-trigger function.
-- Earlier hand-written migrations are kept for history in ./legacy/.

--
-- PostgreSQL database dump
--

-- Dumped from database version 17.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

--
-- Name: insert_daily_stats(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.insert_daily_stats() RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO stats_history (
    date, total_listings, total_vanzare, total_chirie, new_today,
    avg_vanzare_m2, avg_chirie, avg_m2,
    avg_vanzare_centru, avg_vanzare_buiucani, avg_vanzare_rascani, avg_vanzare_ciocana, avg_vanzare_botanica,
    avg_vanzare_constructii_noi, avg_vanzare_secundar,
    avg_vanzare_1cam, avg_vanzare_2cam, avg_vanzare_3cam, avg_vanzare_4plus_cam
  )
  SELECT
    CURRENT_DATE,
    (SELECT COUNT(*) FROM listing),
    (SELECT COUNT(*) FROM listing WHERE offer_type = 'Vând'),
    (SELECT COUNT(*) FROM listing WHERE offer_type IN ('De închiriat lunar', 'De închiriat pe zi')),
    (SELECT COUNT(*) FROM listing WHERE first_date = CURRENT_DATE),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând'),
    (SELECT AVG(price) FROM listing WHERE offer_type = 'De închiriat lunar'),
    (SELECT AVG(m2) FROM listing),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND zone = 'Centru'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND zone = 'Buiucani'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND zone = 'Râșcani'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND zone = 'Ciocana'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND zone = 'Botanica'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND housing_type = 'Construcţii noi'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND housing_type = 'Secundar'),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND rooms = 1),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND rooms = 2),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND rooms = 3),
    (SELECT AVG(price/m2) FROM listing WHERE offer_type = 'Vând' AND rooms >= 4)
  ON CONFLICT (date) DO UPDATE SET
    total_listings = EXCLUDED.total_listings,
    total_vanzare = EXCLUDED.total_vanzare,
    total_chirie = EXCLUDED.total_chirie,
    new_today = EXCLUDED.new_today,
    avg_vanzare_m2 = EXCLUDED.avg_vanzare_m2,
    avg_chirie = EXCLUDED.avg_chirie,
    avg_m2 = EXCLUDED.avg_m2,
    avg_vanzare_centru = EXCLUDED.avg_vanzare_centru,
    avg_vanzare_buiucani = EXCLUDED.avg_vanzare_buiucani,
    avg_vanzare_rascani = EXCLUDED.avg_vanzare_rascani,
    avg_vanzare_ciocana = EXCLUDED.avg_vanzare_ciocana,
    avg_vanzare_botanica = EXCLUDED.avg_vanzare_botanica,
    avg_vanzare_constructii_noi = EXCLUDED.avg_vanzare_constructii_noi,
    avg_vanzare_secundar = EXCLUDED.avg_vanzare_secundar,
    avg_vanzare_1cam = EXCLUDED.avg_vanzare_1cam,
    avg_vanzare_2cam = EXCLUDED.avg_vanzare_2cam,
    avg_vanzare_3cam = EXCLUDED.avg_vanzare_3cam,
    avg_vanzare_4plus_cam = EXCLUDED.avg_vanzare_4plus_cam;
END;
$$;

--
--

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: listing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.listing (
    id integer NOT NULL,
    id_extern character varying(64) NOT NULL,
    title text NOT NULL,
    price numeric(10,2) NOT NULL,
    m2 numeric(5,1) NOT NULL,
    zone character varying(64) NOT NULL,
    rooms integer NOT NULL,
    floor integer NOT NULL,
    offer_type character varying(64) NOT NULL,
    link text NOT NULL,
    first_date date DEFAULT now(),
    last_check date,
    active boolean DEFAULT true,
    street text,
    house_number text,
    housing_type text
);

--
-- Name: avgvanzareprice; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.avgvanzareprice WITH (security_invoker='on') AS
 SELECT avg((price / m2)) AS price_per_m2
   FROM public.listing
  WHERE ((offer_type)::text = 'Vând'::text);

--
-- Name: listing_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.listing_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: listing_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.listing_id_seq OWNED BY public.listing.id;

--
-- Name: price_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.price_history (
    id integer NOT NULL,
    property_id integer,
    old_price numeric(10,2) NOT NULL,
    new_price numeric(10,2) NOT NULL,
    date_change date DEFAULT now()
);

--
-- Name: price_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.price_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: price_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.price_history_id_seq OWNED BY public.price_history.id;

--
-- Name: stats_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stats_history (
    date date DEFAULT CURRENT_DATE NOT NULL,
    total_listings integer,
    total_vanzare integer,
    total_chirie integer,
    new_today integer,
    avg_vanzare_m2 numeric(10,2),
    avg_chirie numeric(10,2),
    avg_m2 numeric(5,1),
    avg_vanzare_centru numeric(10,2),
    avg_vanzare_buiucani numeric(10,2),
    avg_vanzare_rascani numeric(10,2),
    avg_vanzare_ciocana numeric(10,2),
    avg_vanzare_botanica numeric(10,2),
    avg_vanzare_constructii_noi numeric(10,2),
    avg_vanzare_secundar numeric(10,2),
    avg_vanzare_1cam numeric(10,2),
    avg_vanzare_2cam numeric(10,2),
    avg_vanzare_3cam numeric(10,2),
    avg_vanzare_4plus_cam numeric(10,2)
);

--
-- Name: listing id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing ALTER COLUMN id SET DEFAULT nextval('public.listing_id_seq'::regclass);

--
-- Name: price_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history ALTER COLUMN id SET DEFAULT nextval('public.price_history_id_seq'::regclass);

--
-- Name: listing listing_id_extern_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing
    ADD CONSTRAINT listing_id_extern_key UNIQUE (id_extern);

--
-- Name: listing listing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.listing
    ADD CONSTRAINT listing_pkey PRIMARY KEY (id);

--
-- Name: price_history price_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_pkey PRIMARY KEY (id);

--
-- Name: stats_history stats_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stats_history
    ADD CONSTRAINT stats_history_pkey PRIMARY KEY (date);

--
-- Name: idx_listing_dedup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_listing_dedup ON public.listing USING btree (lower(street), house_number, rooms, offer_type) WHERE (active = true);

--
-- Name: price_history price_history_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.listing(id) ON DELETE CASCADE;

--
-- Name: listing; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.listing ENABLE ROW LEVEL SECURITY;

--
-- Name: price_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.price_history ENABLE ROW LEVEL SECURITY;

--
-- Name: stats_history; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stats_history ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

