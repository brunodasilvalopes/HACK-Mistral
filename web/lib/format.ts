const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const JOURS_LONG = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export const parse = (s: string) => new Date(s + "T12:00:00");
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export const frDate = (s: string) => { const d = parse(s); return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]}`; };
export const frDateLong = (s: string) => { const d = parse(s); return `${JOURS_LONG[d.getDay()]} ${d.getDate()} ${MOIS_LONG[d.getMonth()]}`; };
export const dotDate = (s: string) => { const d = parse(s); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`; };

export const eur = (x: number) =>
  Math.abs(x) >= 1000 ? `${Math.round(x / 1000).toLocaleString("fr-FR")} k€` : `${Math.round(x).toLocaleString("fr-FR")} €`;
export const pct = (p: number) => (p >= 0.95 ? ">95 %" : p <= 0.05 ? "<5 %" : `${Math.round(p * 100)} %`);
export const deg = (t: number) => `${t.toFixed(1).replace(".", ",")} °C`;
export const now = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
