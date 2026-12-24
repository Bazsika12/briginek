# Brigichips Arena v0.8.5

## GitHub Pages
Tölts fel **mindent a `bot/` mappán kívül** a `briginek` repó gyökerébe
(`index.html`, `chips.html`, `skin.html`, `game.js`, `shared.js`). Ha a repóban még megvan a régi `skin/` és
`chips/` mappa, töröld. Utána: **Settings → Pages → Deploy from a branch → `main` / `/ (root)`**. Token nem kell: az oldal névtelenül,
csak olvasásra figyeli a `brigichips` chatet (`shared.js`: `TWITCH_CHANNEL`, `IGNORE_USERS`).

> ⚠️ A `bot/` mappát **soha ne húzd be a GitHub webes felületére**. Ott a `.gitignore` nem érvényes,
> és a `token.json` nyilvánosságra kerülhet.

## Használat böngészőben
- **Tiszta játéknézet:** https://bazsika12.github.io/briginek/
- **Streamer vezérlő:** https://bazsika12.github.io/briginek/chips.html
- **Nézői öltöző:** https://bazsika12.github.io/briginek/skin.html

- **Streamer:** a `chips.html` oldalt nyisd meg. Ez maga a játék vezérlősávval (`/?vezerlo=1`);
  a trónharcot a „🔒 Trónharc” gombbal nyithatod és zárhatod (alapból zárva).
- **Tiszta nézet a megosztáshoz:** először a főoldalt nyisd meg egy külön ablakban, utána a `chips.html` oldalt.
- **Nézők:** a `skin.html` oldalon öltöznek, és a kódot bemásolják a chatbe. A választásukat az oldal megjegyzi.
- **`!verify` kód:** 16 karakteres, véletlen, egyszer használható. Nincs kriptográfiai aláírása,
  ezért a forráskód ismeretében hamisítható; csak ruhaválasztásra való.

## Helyi bot (a `!verify` válaszokhoz)
1. A https://dev.twitch.tv/console/apps oldalon regisztrálj alkalmazást
   (Client Type: **Public**, Redirect URL: `http://localhost`).
2. VS Code-ban a **teljes `v0.8.5` mappát** nyisd meg, hogy a bot megtalálja a `shared.js`-t.
3. A Terminalban: `pip install -r bot/requirements.txt`
4. A `bot/config.example.json` fájlt másold `bot/config.json` néven, és állítsd be:
   - `channel`: `brigichips`
   - `client_id`: a regisztrált alkalmazásé
   - `test_mode`: `false`
   - `require_local_client`: `false`
5. Indítás a Terminalban: `python bot/bot.py`
6. A kiírt Device Code linket a **BGM965** fiókkal hagyd jóvá.

## Buktatók
- **Egy játékfül böngészőnként:** ha több fül nyílik meg, csak az elsőben fut a játék, a többi csak vezérlő.
  Először a játék fülét nyisd meg, és hagyd látható ablakban (a háttérfül animációja megáll). Ha a játék
  fülét bezárod vagy újratöltöd, egy várakozó fül veszi át.
- **OBS (mellékesen):** a Browser Source tárhelye külön van a Chrome-tól és a Brave-től. A zárást,
  a ruhát, a munkákat és a képességpontokat ott kell beállítani (`?vezerlo=1`, „Interact”).
- **Panelek:** a `?vezerlo=1` nézetben eltakarhatják a parancslista vagy a farm egy részét;
  adáshoz a sima főoldalt használd.
- **Felhasznált kódok:** a `bot/used_codes.json` és a böngésző listája független. A bot „elfogadva”
  válasza nem jelenti, hogy a ruha meg is jelent: ehhez a játéknak futnia kell.
- **`localhost` (VS Code Live Server is):** az oldal bot módban fut, nem csatlakozik közvetlenül
  a Twitchhez. A közvetlen módot a GitHub Pages címen próbáld.
- **BGM965:** az üzeneteit a játék és a bot is kihagyja, ezért másik fiókkal tesztelj.

## Játékoslista és munkák (`?vezerlo=1`)
- A jobb alsó „👥 Játékosok” panel a belépett (join) játékosokat mutatja, a legrégebben tétlen elöl.
  2 perc tétlenség után a sor piros. Tétlenség: ennyi ideje nem írt a chatbe.
- **Munkaváltás:** a játékos sorában válaszd ki: Fa, Kő, Hal, Malom, Farm, Építés, Őr; a „–” leállítja.
- 8 másodpercenként legfeljebb egy kiosztott munka indul, sorban a játékosok között, és csak üres sornál
  (a chat elsőbbséget kap). Malomhoz és építéshez 1 fa kell, legfeljebb 8 épület lehet.
  Az Őr csak akkor lép, ha van ellenség.
- A beállítás újratöltés után is megmarad; kiszálláskor (leave) törlődik.

## Szintek és képességfa
- XP a chatből vagy a vezérlő gombjaival indított, sikeres akcióért és a trónharcért jár.
  A kiosztott munka nem ad XP-t. A haladás kiszállás után is megmarad.
- Az L. szinthez összesen 25·L·(L−1) XP kell (50, 150, 300…). Minden új szint egy képességpont.
- A pontokat a streamer osztja el: „🌳 Képességfa” panel → játékos → **+1**. Visszavenni nem lehet.

| Ág | 1. | 2. | 3. |
|---|---|---|---|
| Gyűjtő | fa +1 | kő és hal +1 | farm: +1 hal |
| Építő | 25%-kal gyorsabb | 35% esély: a fa megmarad | kétszer gyorsabb |
| Harcos | párbajban +2 sebzés | párbajban +4 sebzés | egyszerre 2 ellenséget űz el |

- A játékos a `!skill` paranccsal látja a szintjét, XP-jét és szabad pontjait.

## Chat parancsok
`!join` `!leave` `!parancs` `!skill` `!verify KÓD` `!fa` `!kő` `!hal` `!farm` `!malom` (1 fa) `!épít` (1 fa)
`!harc` `!trón` `!alvás` `!nappal` `!skin klasszikus|lovag|halasz|varazslo|ninja|macska`

## Ellenőrzés állapota
**Kipróbálva** (automata böngészőteszt, ál-Twitch-kapcsolattal):
- chat parancsok, csatlakozás, várakozási idők, `!` nélküli felület;
- játékoslista, tétlenség-kiemelés, munkaváltás, időzített munkák;
- XP, szintek, képességfa, párbajbónusz, mentés újratöltés után;
- öltöző és streamer ruha.

**Még élőben kell próbálni:**
- valódi Twitch chat GitHub Pagesen (nem BGM965 fiókkal);
- OBS Browser Source (mentés, „Interact”, panelek);
- valódi kontroller (AFK-észlelés);
- valódi bot: Device Code belépés, `!verify` válasz, token frissítés;
- az XP- és képességértékek egyensúlya.
