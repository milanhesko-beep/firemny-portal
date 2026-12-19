# Firemný portál

Interný portál pre zamestnancov, manažérov, architektov, dielňu a majiteľov.
Jedna PWA appka (`index.html`) + Firebase (prihlásenie a databáza). Hosting: GitHub Pages.

## Moduly
Nástenka a oznamy · Dochádzka · Žiadosti so schvaľovaním (dovolenka, PN, nákup, výdavky) · Projekty a zákazky ·
Výkresy s revíziami a schvaľovaním · Úlohy (kanban) · Dielňa: výrobné zákazky, sklad, pohyby skladu, stroje a servis ·
Výkaz hodín na projekty · Obchod (CRM): zákazníci, príležitosti, aktivity · Dodávatelia a objednávky · Agenda firmy (opakované termíny) · Dlhodobé úlohy a ciele · Faktúry vydané/prijaté · Kalendár všetkých termínov · Dokumenty · Kontakty · Reporty pre vedenie · Ľudia a prístupy · Nastavenia a záloha.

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

## Verzia s dátami na vlastnom PC (na predaj)
Priečinok `local/`: program, ktorý beží na jednom počítači vo firme, ukladá dáta iba tam a sám ich zálohuje.
Kolegovia sa pripájajú prehliadačom vo firemnej sieti. Používa ten istý `index.html` (režim `LOCAL`), online verzia sa nemení.

- Spustenie počas vývoja: `node local/server.js` (bez knižníc). Premenné: `FP_DATA` priečinok dát, `FP_PORT` port, `FP_NO_BROWSER=1`.
- Program pre Windows: `node local/build.js` → `dist/FiremnyPortal.exe` (Node.js SEA, súbory portálu sú vložené dnu).
- Návod pre kupujúceho: `local/NAVOD.txt`.
- Oprávnenia sú v `local/server.js` (`canRead`, `canWrite`) a zodpovedajú `firestore.rules`. **Pri novej kolekcii v portáli ju pridaj do `COLS` a pravidiel aj tam**, inak ju lokálna verzia zamietne.
