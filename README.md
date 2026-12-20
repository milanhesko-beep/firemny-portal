# Firemný portál

Interný portál pre zamestnancov, manažérov, architektov, dielňu a majiteľov.
Jedna PWA appka (`index.html`) + Firebase (prihlásenie a databáza). Hosting: GitHub Pages.

## Moduly
Nástenka a oznamy · Dochádzka · Žiadosti so schvaľovaním (dovolenka, PN, nákup, výdavky) · Projekty a zákazky ·
Výkresy s revíziami a schvaľovaním · Úlohy (kanban) · Dielňa: výrobné zákazky, sklad, pohyby skladu, stroje a servis ·
Výkaz hodín na projekty · Obchod (CRM): zákazníci, príležitosti, aktivity · Dodávatelia a objednávky · Agenda firmy (opakované termíny) · Dlhodobé úlohy a ciele · Faktúry vydané/prijaté · Kalendár všetkých termínov · Dokumenty · Kontakty (zameranie, funkcia, adresa, IČO/DIČ/IBAN, súhlas GDPR, import/export CSV) · Marketing (kampane s ROI, newsletter podľa zamerania, obsahový plán, zdroje zákaziek) · E-mail a agent (aj prílohy a faktúry z Gmailu) · Súbory (PDF, fotky, výkresy do 10 MB pri projektoch, dokumentoch, sklade, výrobe, vozidlách a faktúrach) · Vozidlá (STK, EK, diaľničná známka, poistky) · Náradie a požičovňa · Plánovanie montáží (ročný diár firiem/partií, plán a skutočnosť, stavba, ubytovanie) · Konfigurátor nábytku (konfigurator.html) prepojený s CRM a výrobou · Reporty pre vedenie · Ľudia a prístupy · Nastavenia a záloha.

## E-mailový agent
Súbory v `agent/` sa vkladajú do Google Apps Script (návod je v portáli: E-mail a agent → Nastavenie agenta).
Agent každých 5 minút odošle e-maily napísané v portáli a roztriedi novú poštu v Gmaile (štítky „Portál/…“, zhrnutie, návrh odpovede ako koncept).
S kľúčom `ANTHROPIC_API_KEY` triedi cez Claude (`claude-opus-5-5`, so zapnutým server-side fallbackom), bez neho podľa kľúčových slov.
Sám nikdy neodpovedá. Odpoveď „ODHLÁSIŤ“ zruší súhlas kontaktu s marketingom.

## Súbory
Súbory sa ukladajú do Firestore po častiach (`files` = popis, `fileparts` = obsah po 700 kB), max. 10 MB na súbor. Na pláne Spark je spolu 1 GB.

## Roly
| | Majiteľ | Manažér | Architekt | Dielňa | Zamestnanec |
|---|---|---|---|---|---|
| Vlastná dochádzka, hodiny, žiadosti, úlohy | ✔ | ✔ | ✔ | ✔ | ✔ |
| Dochádzka a hodiny celého tímu, schvaľovanie | ✔ | ✔ | – | – | – |
| Projekty a výkresy (úpravy) | ✔ | ✔ | ✔ | čítanie | čítanie |
| Dielňa, sklad, stroje (úpravy) | ✔ | ✔ | čítanie | ✔ | čítanie |
| Reporty | ✔ | ✔ (bez miezd) | – | – | – |
| Sadzby, zmena rolí, vypnutie prístupu | ✔ | – | – | – | – |

Prístupy strážia pravidlá v `firestore.rules` priamo v databáze, nielen appka.

## Pozývanie
Ľudia a prístupy → Pozvať (e-mail + rola) → človek sa zaregistruje s tým e-mailom a potvrdí ho → má prístup.
Prvý človek, ktorý sa prihlási do nového portálu, sa stane majiteľom.

## Ukážkový režim
Pridaj na koniec adresy `?demo` (napr. `…/firemny-portal/?demo`) – portál beží s ukážkovými dátami len v prehliadači a dá sa prepínať medzi rolami.

## Firebase
Projekt `firemny-portal`, databáza Firestore v EÚ (eur3), prihlásenie e-mail/heslo a Google, povolená doména `milanhesko-beep.github.io`.

## Nasadenie zmien
Pri každej zmene zvýš `SHELL` v `sw.js`. Po zmene `firestore.rules` ich vlož do Firebase konzoly (Firestore → Rules → Publish).
