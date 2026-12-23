import config from "./config.js";
import { entschluessle } from "./tresor.js";
import { holeAdresse, ladeHoch, UploadFehler } from "./upload.js";

const $ = (id) => document.getElementById(id);
const GLEICHZEITIG = 2;
const eingerichtet = !config.workerAdresse.includes("DEIN-NAME");

/* ---------- Inhalte ---------- */

function zeigeInhalt(inhalt) {
  document.title = inhalt.titel;
  $("namenszug").alt = inhalt.titel;
  $("namenszug").src = inhalt.namenszug;
  $("datum").textContent = inhalt.datum;
  $("einladung").textContent = inhalt.einladung;
  $("details").replaceChildren(
    ...inhalt.details.map((text) => Object.assign(document.createElement("p"), { textContent: text })),
  );
  $("ablauf").replaceChildren();
  for (const punkt of inhalt.ablauf) {
    const li = document.createElement("li");
    const zeit = Object.assign(document.createElement("time"), { textContent: punkt.zeit });
    const bild = Object.assign(document.createElement("img"), { src: `bilder/${punkt.bild}.webp`, alt: "" });
    const text = document.createElement("div");
    text.append(punkt.text);
    if (punkt.karte) {
      const link = Object.assign(document.createElement("a"), {
        href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(punkt.karte)}`,
        target: "_blank",
        rel: "noopener",
        textContent: "Karte öffnen",
      });
      text.append(document.createElement("br"), link);
    }
    li.append(bild, zeit, text);
    $("ablauf").append(li);
  }
  $("tor").hidden = true;
  $("titel").hidden = false;
  document.querySelector("main").hidden = false;
}
$("zu-fotos").addEventListener("click", () => {
  $("fotos").scrollIntoView();
  $("fotos-titel").focus({ preventScroll: true });
});

/* ---------- Gespeicherte Angaben (privates Surfen kann das sperren) ---------- */

const merker = {
  lies(name) {
    try { return localStorage.getItem(name) ?? ""; } catch { return ""; }
  },
  setze(name, wert) {
    try { localStorage.setItem(name, wert); } catch { /* dann eben nur bis zum Schließen */ }
  },
};

/* ---------- Einlass: Der Code entschlüsselt die Seite ---------- */

let code = "";

function hinweis(text) {
  $("hinweis").textContent = text;
  $("hinweis").hidden = !text;
}

function frageCode(text) {
  $("tor-text").textContent = text;
  $("code-formular").hidden = false;
}

async function oeffne(versuch) {
  $("code-formular").hidden = true;
  $("tor-text").textContent = "Einen Moment …";
  let inhalt;
  try {
    const antwort = await fetch("inhalt.json", { cache: "no-cache" });
    if (!antwort.ok) throw new Error(antwort.status);
    inhalt = await entschluessle(await antwort.json(), versuch);
  } catch {
    return frageCode("Die Seite konnte nicht geladen werden. Prüft eure Verbindung und versucht es noch einmal.");
  }
  if (!inhalt) {
    if (merker.lies("upload-code") === versuch) merker.setze("upload-code", "");
    return frageCode("Der Code stimmt nicht. Scannt den QR-Code noch einmal oder tippt den Code ein.");
  }
  code = versuch;
  merker.setze("upload-code", code);
  zeigeInhalt(inhalt);
  if (eingerichtet) $("upload").hidden = false;
  else hinweis("Der Foto-Upload wird gerade noch eingerichtet. Schaut bald wieder vorbei.");
}

function leseCode() {
  if (code) return; // schon offen
  const versuch = new URLSearchParams(location.hash.slice(1)).get("code") || merker.lies("upload-code");
  if (versuch) oeffne(versuch);
  else frageCode("Diese Seite ist nur für unsere Gäste. Scannt den QR-Code auf eurer Einladung oder tippt den Code ein.");
}

$("code-formular").addEventListener("submit", (e) => {
  e.preventDefault();
  const versuch = $("code").value.trim();
  if (versuch) oeffne(versuch);
});
addEventListener("hashchange", leseCode);

$("gast").value = merker.lies("gast");
$("gast").addEventListener("change", () => merker.setze("gast", $("gast").value.trim()));

/* ---------- Warteschlange ---------- */

const eintraege = []; // { datei, li, text, anteil, stand: wartet | laeuft | fertig | fehler | abgelehnt }
let aktiv = 0;
let gestoppt = false; // Code falsch oder Speicher voll
let sperre = null;

$("auswaehlen").addEventListener("click", () => $("dateien").click());
$("dateien").addEventListener("change", () => {
  const bekannt = new Set(eintraege.map((e) => schluessel(e.datei)));
  const neue = [];
  for (const datei of $("dateien").files) {
    if (bekannt.has(schluessel(datei))) continue;
    bekannt.add(schluessel(datei));
    neue.push(legeAn(datei));
  }
  $("dateien").value = "";
  if (!neue.length) return;
  gestoppt = false;
  hinweis("");
  zeichneVorschauen(neue);
  starte();
});
$("nochmal").addEventListener("click", wiederhole);

function schluessel(datei) {
  return `${datei.name}|${datei.size}|${datei.lastModified}`;
}

function legeAn(datei) {
  const li = document.createElement("li");
  const bild = Object.assign(document.createElement("div"), { className: "bild" });
  bild.append(Object.assign(document.createElement("span"), { textContent: datei.name }));
  const text = Object.assign(document.createElement("div"), { textContent: "Wartet" });
  li.append(bild, text);
  $("abzuege").append(li);
  const eintrag = { datei, li, bild, text, anteil: 0, stand: "wartet" };
  eintraege.push(eintrag);
  return eintrag;
}

// Nacheinander und klein, damit auch ältere Handys genug Speicher haben
async function zeichneVorschauen(liste) {
  for (const { datei, bild } of liste) {
    if (!datei.type.startsWith("image/")) continue;
    try {
      const klein = await createImageBitmap(datei, { resizeWidth: 260, resizeQuality: "medium" });
      const canvas = Object.assign(document.createElement("canvas"), { width: klein.width, height: klein.height });
      canvas.getContext("2d").drawImage(klein, 0, 0);
      klein.close();
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", datei.name);
      bild.replaceChildren(canvas);
    } catch { /* Format ohne Vorschau: Dateiname bleibt stehen */ }
  }
}

function setze(eintrag, stand, text) {
  eintrag.stand = stand;
  eintrag.text.textContent = text;
  eintrag.li.classList.toggle("fehler", stand === "fehler" || stand === "abgelehnt");
  zeigeStand();
}

function fortschritt(eintrag, anteil) {
  eintrag.anteil = anteil;
  eintrag.li.style.setProperty("--fertig", anteil);
  if (eintrag.stand === "laeuft") eintrag.text.textContent = `${Math.floor(anteil * 100)} %`;
  zeigeBalken();
}

function wiederhole() {
  gestoppt = false;
  hinweis("");
  for (const e of eintraege) {
    if (e.stand !== "fehler") continue;
    fortschritt(e, 0);
    setze(e, "wartet", "Wartet");
  }
  starte();
}

function starte() {
  while (!gestoppt && aktiv < GLEICHZEITIG) {
    const eintrag = eintraege.find((e) => e.stand === "wartet");
    if (!eintrag) break;
    aktiv++;
    bearbeite(eintrag).finally(() => {
      aktiv--;
      starte();
      zeigeStand();
    });
  }
  bildschirmAnlassen();
  zeigeStand();
}

async function bearbeite(eintrag) {
  const { datei } = eintrag;
  setze(eintrag, "laeuft", "0 %");
  try {
    if (!datei.size) throw new UploadFehler("datei", "Die Datei ist leer.");
    await ladeHoch(
      datei,
      () => holeAdresse(config.workerAdresse, {
        code, gast: $("gast").value.trim(), name: datei.name, typ: datei.type, groesse: datei.size,
      }),
      (anteil) => fortschritt(eintrag, anteil),
    );
    setze(eintrag, "fertig", "Fertig");
  } catch (e) {
    const art = e instanceof UploadFehler ? e.art : "netz";
    if (art === "datei") return setze(eintrag, "abgelehnt", e.message);
    setze(eintrag, "fehler", "Nicht hochgeladen");
    if (art === "netz") return;
    // Betrifft alle Dateien: anhalten statt jede einzeln scheitern lassen
    gestoppt = true;
    for (const rest of eintraege) if (rest.stand === "wartet") setze(rest, "fehler", "Nicht hochgeladen");
    if (art === "code") {
      hinweis("Der Upload nimmt euren Code gerade nicht an. Gebt dem Brautpaar Bescheid und versucht es später noch einmal.");
    } else if (art === "voll") {
      hinweis("Der Speicher ist voll. Gebt dem Brautpaar Bescheid und versucht es später noch einmal.");
    } else {
      hinweis(e.message);
    }
  }
}

/* ---------- Anzeige ---------- */

const zaehle = (...staende) => eintraege.filter((e) => staende.includes(e.stand)).length;
const unterwegs = () => zaehle("wartet", "laeuft") > 0;
const mehrzahl = (n) => (n === 1 ? "1 Datei" : `${n} Dateien`);

function zeigeBalken() {
  const zaehlt = eintraege.filter((e) => e.stand !== "abgelehnt");
  const gesamt = zaehlt.reduce((s, e) => s + e.datei.size, 0);
  $("stand-balken").value = gesamt ? zaehlt.reduce((s, e) => s + e.datei.size * e.anteil, 0) / gesamt : 0;
}

function zeigeStand() {
  if (!eintraege.length) return;
  const fertig = zaehle("fertig");
  const fehler = zaehle("fehler");
  const abgelehnt = zaehle("abgelehnt");
  const teile = [];
  if (unterwegs()) teile.push(`${fertig} von ${mehrzahl(eintraege.length)} hochgeladen`);
  else {
    if (fertig) teile.push(`${mehrzahl(fertig)} hochgeladen. Danke!`);
    if (fehler) teile.push(`${mehrzahl(fehler)} noch nicht hochgeladen.`);
    if (abgelehnt) teile.push(`${mehrzahl(abgelehnt)} nicht möglich.`);
  }
  const text = teile.join(" ");
  if ($("stand-text").textContent !== text) $("stand-text").textContent = text;
  $("stand").hidden = false;
  $("offen-lassen").hidden = !unterwegs();
  $("nochmal").hidden = unterwegs() || !fehler;
  $("nochmal").textContent = `${mehrzahl(fehler)} noch einmal versuchen`;
  zeigeBalken();
}

// Verhindert, dass das Handy beim Hochladen einschläft (falls unterstützt)
async function bildschirmAnlassen() {
  try {
    if (unterwegs() && document.visibilityState === "visible" && (!sperre || sperre.released)) {
      sperre = await navigator.wakeLock?.request("screen");
    }
    if (!unterwegs()) await sperre?.release();
  } catch { /* nicht unterstützt oder Akku schwach */ }
}
document.addEventListener("visibilitychange", bildschirmAnlassen);
addEventListener("beforeunload", (e) => { if (unterwegs()) e.preventDefault(); });

leseCode();
