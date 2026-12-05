"use client";
import { DEFAULT_CLIENT, type Client } from "./types";

// Démo : profil et session gardés dans le navigateur (localStorage). Aucun mot de passe n'est stocké.
const K_CLIENT = "amont.client.v1";
const K_SESSION = "amont.session.v1";

export interface Session { email: string; org: string }

const read = <T,>(k: string): T | null => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
};

export const loadClient = () => { const c = read<Client>(K_CLIENT); return c ? { ...DEFAULT_CLIENT, ...c } : null; };
export const saveClient = (c: Client) => localStorage.setItem(K_CLIENT, JSON.stringify(c));
export const loadSession = () => read<Session>(K_SESSION);
export const saveSession = (s: Session) => localStorage.setItem(K_SESSION, JSON.stringify(s));
// Démo : se déconnecter efface aussi le profil du site, pour pouvoir recréer un compte de zéro.
export const signOut = () => { localStorage.removeItem(K_SESSION); localStorage.removeItem(K_CLIENT); };

export const initials = (s: string) =>
  s.split(/[@.\s_-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "A";

export const CITIES: { name: string; lat: number; lon: number }[] = [
  { name: "Saclay", lat: 48.73, lon: 2.17 },
  { name: "Paris", lat: 48.86, lon: 2.35 },
  { name: "Marseille", lat: 43.3, lon: 5.37 },
  { name: "Lyon", lat: 45.76, lon: 4.84 },
  { name: "Lille", lat: 50.63, lon: 3.06 },
  { name: "Bordeaux", lat: 44.84, lon: -0.58 },
  { name: "Strasbourg", lat: 48.58, lon: 7.75 },
  { name: "Toulouse", lat: 43.6, lon: 1.44 },
];

export const SUPPLIERS = ["EDF Entreprises", "Engie", "TotalEnergies", "Alpiq", "Gazel Énergie", "Autre"];
