--
-- PostgreSQL database dump
--

\restrict Lc80jJeRE1eeisQAOP56ugOMKRbtrabqqdL2zfgYwsuij6A3Kg69nhVwHNj6b4o

-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12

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
-- Data for Name: films; Type: TABLE DATA; Schema: triploom; Owner: -
--

INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q60424165', 'RRR', 2022, 187, 'Telugu', 'Action') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q13417189', 'Interstellar', 2014, 169, 'English', 'Sci-Fi') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q229633', '3 Idiots', 2009, 164, 'Hindi', 'Comedy') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q155653', 'Spirited Away', 2001, 125, 'Japanese', 'Fantasy') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q13423399', 'The Lunchbox', 2013, 105, 'Hindi', 'Romance') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q109228991', 'Dune: Part Two', 2024, 165, 'English', 'Sci-Fi') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q21697406', 'Your Name', 2016, 107, 'Japanese', 'Romance') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q114322727', 'Kantara', 2022, 148, 'Kannada', 'Thriller') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q20856802', 'La La Land', 2016, 128, 'English', 'Musical') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q25188', 'Inception', 2010, 148, 'English', 'Sci-Fi') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q13897247', 'Baahubali: The Beginning', 2015, 159, 'Telugu', 'Action') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q196602', 'Kiki''s Delivery Service', 1989, 103, 'Japanese', 'Fantasy') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q3521099', 'The Grand Budapest Hotel', 2014, 99, 'English', 'Comedy') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q15401703', 'Drishyam', 2013, 160, 'Malayalam', 'Thriller') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q843949', 'Lagaan', 2001, 224, 'Hindi', 'Drama') ON CONFLICT DO NOTHING;
INSERT INTO triploom.films (qid, title, year, minutes, language, genre) VALUES ('Q102147287', 'Vikram', 2022, 173, 'Tamil', 'Action') ON CONFLICT DO NOTHING;


--
-- PostgreSQL database dump complete
--

\unrestrict Lc80jJeRE1eeisQAOP56ugOMKRbtrabqqdL2zfgYwsuij6A3Kg69nhVwHNj6b4o
