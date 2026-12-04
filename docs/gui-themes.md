# Die Spieloberfläche im Content-Projekt gestalten

**Farben, Positionen, Abstände und Animationen** gehören in eine CSS-Datei deines Spiels. **Welche Buttons es gibt und was sie tun**, steht in der Game-Definition. Für beides brauchst du weder Engine-JavaScript noch Änderungen an `web/engine/style.css`.

Die **Nachtschicht** ist das lauffähige Beispiel: [Game-Definition](../examples/nightshift/game.json) · [Stylesheet](../examples/nightshift/ui/theme.css) · [Icons und Beschriftungen](../examples/nightshift/ui/). Am Titel öffnet der Hamburger **Spielmenü** einen Drawer mit Spielständen und Kapitelwahl. In der Szene öffnet die linke Lasche das Schichtpult mit **Dienstbuch** und **Rucksack**.

## 1. Das Stylesheet anmelden

1. Im **Content-Manifest** `schemaSet` auf `"1.9.0"` und `requires.major` / `requires.minMinor` auf `1` / `9` setzen. Vorhandene `capabilities`, Definitionen und Sprachdateien beibehalten. Themes ohne Titel-Overlay werden bereits von `1.8.0` unterstützt.
2. Im Verzeichnis mit `manifest.json` den Unterordner `ui/` und darin `theme.css` anlegen. Der Pfad ist relativ zum Paketstamm, auch wenn die Game-Definition unter `definitions/game/` liegt.
3. In der von `manifest.entryGame` bezeichneten **Game-Definition** die folgenden Felder in `hud` ergänzen:

```json
{
  "stylesheet": "ui/theme.css",
  "layout": { "mode": "overlay" }
}
```

Zum ersten Test genügt diese **eine** Regel:

```css
.gd-ui button { background: #193740; color: #fff3d4; border: 2px solid #d6aa66; }
```

Sie gilt beim Start, im Spiel und auch für erst später erzeugte Antworten, Inventarzeilen und Formularbuttons. Mit `overlay` füllt die Szene den Spielbereich; die GUI liegt darüber. Ohne `stylesheet` gilt weiterhin das Standarddesign.

## 2. Eine Lasche, einen Button und ein Untermenü definieren

Dieser vollständige `hud`-Wert baut eine linke Menülasche, einen Rucksack-Direktzugriff und ein Untermenü. Die Titelseite verwendet weiter das Standardmenü.

```json
{
  "stylesheet": "ui/theme.css",
  "layout": { "mode": "overlay" },
  "components": { "menu-toggle": { "visible": false } },
  "buttons": {
    "lasche":   { "command": "menu" },
    "weiter":   { "command": "resume" },
    "rucksack": { "command": "inventory", "label": "ui.bag", "icon": "asset:ui-bag" },
    "optionen": { "page": "pult", "label": "ui.settings" },
    "ton":      { "command": "audio" },
    "sprache":  { "command": "language" }
  },
  "shortcuts": ["lasche", "rucksack"],
  "menu": { "pages": {
    "pause": { "title": "ui.drawer", "buttons": ["weiter", "rucksack", "optionen"] },
    "pult":  { "title": "ui.settings", "buttons": ["ton", "sprache"] }
  } }
}
```

In der **deutschen Sprachtabelle** ergänzen: `"ui.bag": "Rucksack"`, `"ui.drawer": "Schichtpult"`, `"ui.settings": "Einstellungen"`; entsprechend für jede weitere Pflichtsprache. In der **Asset-Registry** den Eintrag `"asset:ui-bag": {"category":"image","variants":[{"path":"ui/bag.svg"}]}` ergänzen und das Bild dort ablegen. Für einen reinen Textbutton `icon` weglassen. In der Nachtschicht ist [ui/assets.json](../examples/nightshift/ui/assets.json) die Registry für GUI-Bilder.

**Ein eigener Spielbefehl:** In der Nachtschicht öffnet `dienstbuch` die registrierte Ansicht `view:shift-journal`. So ergänzt du einen selbst benannten Button unter `hud.buttons`:

```json
"dienstbuch": {
  "label": "ui.journal",
  "action": { "type": "core:open-view", "params": { "view": "view:shift-journal" } }
}
```

Trage `"dienstbuch"` an der gewünschten Stelle in `menu.pages.pause.buttons` oder `shortcuts` ein. Registriere `core:open-view` mit Version `1` in `manifest.requires.capabilities`, die Ansicht in `manifest.definitions` und `ui.journal` in den Sprachtabellen. Für eine Folge von Spielschritten verweist `action` mit `core:run-event` auf dein Event. Die Nachtschicht führt [die Ansicht](../examples/nightshift/ui/dienstbuch.json) und [ihre Registrierung](../examples/nightshift/ui/package-part.json) beim Beispielbau mit den fünf Kapiteln zusammen. In einem normalen Content-Projekt reicht das vorhandene Manifest.

### Was steuert welches Feld?

| Feld | Wirkung |
|---|---|
| `buttons.<id>` | Eigene ID aus Kleinbuchstaben, Ziffern und Bindestrichen, beginnend mit einem Buchstaben. Der Schlüssel bleibt über Übersetzungen hinweg gleich. Genau **eines** von `command`, `page`, `action` wählen. |
| `label`, `icon` | `label` ist ein Textschlüssel; bei `command` ohne eigenes Label wird der übersetzte Standardname verwendet. Bei `page` und `action` ist ein Label Pflicht. Das optionale Bild ist dekorativ; der Text bleibt der zugängliche Name. |
| `shortcuts` | IDs in der Szene, in DOM- und Tab-Reihenfolge. Ein `menu`-Shortcut öffnet das Pausenmenü, `inventory` direkt das Inventar. `start` und `resume` gehören auf Menüseiten. |
| `menu.pages` | `home` ersetzt die Titelseite, `pause` die Pausenseite. Für jede fehlende Hauptseite greift die bisherige Konfiguration (`menu.items` bzw. Standardliste). In einer eigenen Hauptseite müssen `start` bzw. `resume` ohne Bedingung erreichbar sein. |
| `page`, `buttons` einer Seite | `page` verweist auf eine eigene Unterseite. Ihr `buttons`-Array bestimmt Reihenfolge und Inhalt. Normale Unterseiten erhalten **Zurück**. Ab 1.9 kann eine Unterseite mit `presentation: "overlay"` über der Titelkarte geöffnet werden (siehe unten). Keine Zyklen; eigene Seiten-IDs dürfen keine eingebauten Seiten ersetzen. |
| `chapter`, `scene` | Optionaler Geltungsbereich eines Buttons, z. B. `"chapter":"chapter:sky-observatory","scene":"scene:sky-lab"`. `scene` erfordert `chapter`. Szenenlokale Aktionen auf ihren tatsächlichen Geltungsbereich beschränken. |
| `visibleWhen`, `enabledWhen` | Ist die Bedingung `visibleWhen` nicht erfüllt, fehlt der Button. Ist nur `enabledWhen` nicht erfüllt, bleibt er sichtbar und gesperrt. Beide Felder erwarten Engine-Bedingungen der Form `{ "type": …, "params": … }`. |
| `components` | `title`, `actions`, `status`, `menu-toggle`, `shortcuts`, `completion` akzeptieren `visible: false` und/oder `visibleWhen`. Die normale Menütaste bleibt als Rückweg sichtbar, wenn kein verfügbarer `menu`-Shortcut sie ersetzt. Eine ausgeblendete Aktionsleiste lässt sich über den Befehl `actions` erreichen. |

Die Menübefehle sind `menu`, `start`, `resume`, `chapters`, `restart`, `fullscreen`, `objectives`, `inventory`, `hints`, `saves`, `audio`, `language`, `actions` und `verbs`. Die Engine bietet nur passende Befehle an: etwa `language` in einer mehrsprachigen Szene, `hints` bei verfügbaren Hinweisen, `fullscreen` bei Browserunterstützung und `saves` bei konfigurierten Produktions-Spielständen. Auf dem Titel gibt es noch keinen Szenenzustand für Spielaktionen oder Bedingungen.

Beispiel für eine Reaktion auf ein Spielereignis: `marke` in der Nachtschicht hat `visibleWhen: {"type":"core:value","params":{"scope":"global","key":"entries","op":"gte","value":1}}`. Erst nach dem ersten Diensteintrag erscheint **Dienstmarke zeigen**. Bedingungen, Variablen und Aktionen werden wie bei Szeneninteraktionen geprüft. CSS verändert keinen Spielstand und schaltet keine gesperrte Aktion frei.

## 3. Das Menü links über die Szene schieben

Diese Regeln in `ui/theme.css` sind zusammen mit dem `hud`-Beispiel oben verwendbar:

```css
.gd-ui [data-ui="shortcuts"] [data-id="lasche"] {
  position: absolute; left: 0; top: 36%;
  min-width: 44px; min-height: 44px;
  writing-mode: vertical-rl; border-radius: 0 .6rem .6rem 0;
}
.gd-ui [data-ui="menu"] {
  position: fixed; inset: 0 auto 0 0; margin: 0;
  width: min(24rem, 94vw); height: 100dvh; max-height: 100dvh;
  overflow: auto; overscroll-behavior: contain;
  transform: translateX(0); transition: transform 240ms ease-out;
}
.gd-ui [data-ui="menu"][data-state="opening"],
.gd-ui [data-ui="menu"][data-state="closing"] { transform: translateX(-104%); }
.gd-ui [data-ui="menu"]::backdrop { background: rgb(6 25 34 / .52); }
@media (max-width: 700px) {
  .gd-ui [data-ui="menu"] { width: min(22rem, 94vw); }
  .gd-ui [data-page="pause"] [data-ui="menu-items"] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (prefers-reduced-motion: reduce) {
  .gd-ui [data-ui="menu"] { transition: none; }
}
```

Nur das Menü bewegt sich. Beim Öffnen setzt die Engine `opening`, öffnet den nativen modalen Dialog und wechselt für das Animationsziel auf `open`. Bei `closing` bleiben Welt und Eingabe bis zum Ende gesperrt. Die Engine wartet auf endliche Animationen/Übergänge **am Menü selbst**, höchstens eine Sekunde. Nach `closed` geht der Fokus zum Auslöser zurück. Bei reduzierter Bewegung erfolgt der Menüwechsel sofort.

### Seitenmenü über dem Titelbildschirm

Dein Hamburger zeigt schon mit `"page": "drawer"` auf eine Unterseite? Mit **Schema `1.9.0` / API `1.9`** ergänze in `game.hud.menu.pages` nur die Darstellungsart:

```json
"drawer": {
  "title": "menu.title",
  "buttons": [],
  "presentation": "overlay"
}
```

`menu.title` gehört in die Sprachdateien. Ein minimaler Einstieg ist `"home": {"buttons":["start","hamburger"]}` mit den Buttondefinitionen `"start": {"command":"start"}` und `"hamburger": {"page":"drawer","label":"menu.title"}`. Bei leerer Liste erscheint nur **Schließen**; mit Button-IDs in `drawer.buttons` kommen deine Einträge dazu.

Der Titel bleibt einschließlich seiner laufenden CSS-Animationen montiert. Der Dialog liegt daneben unter derselben `.gd-ui`-Wurzel und verwendet die Menüregeln aus Abschnitt 3. Regeln nur für einen Titel-Drawer lassen sich z. B. so ergänzen:

```css
.gd-ui[data-ui="home"] [data-ui="menu"] { width: min(20rem, 50vw); }
.gd-ui[data-ui="home"] [data-ui="menu"]::backdrop { background: rgb(8 20 30 / .45); }
```

`data-page="drawer"` bezeichnet die Einstiegsseite im Dialog; beim Navigieren im Drawer wechselt `data-page` zur jeweiligen Unterseite. **Zurück** navigiert innerhalb des Drawers. **Esc**, der durchgehend vorhandene Button `[data-id="close"]` und ein Klick/Tap auf die Abdunklung schließen den ganzen Titel-Drawer. Der schließende Klick wird verbraucht und der Fokus kehrt zum öffnenden Button zurück. Der Standardtext „Schließen“/„Close“ lässt sich im Content mit `engine.menu.close` übersetzen.

Ohne `presentation` wechselt der Hamburger wie bisher die Seite in der Titelkarte. `presentation: "overlay"` ist für eigene Unterseiten bestimmt; `home` und `pause` sind Einstiegspunkte. Ist bereits ein Menüdialog offen, navigiert er im selben Dialog weiter.

## 4. Globale Regeln gezielt überschreiben

```css
.gd-ui { --hud-surface: #193740; --hud-text: #fff3d4; --hud-accent: #ffd070; }
.gd-ui button { border-radius: .3rem; }                            /* alle Buttons */
.gd-ui [data-ui="dialogue"] button { border-radius: 1.5rem; }      /* nur Antworten und Dialogsteuerung */
.gd-ui [data-ui="menu"] [data-id="rucksack"] { color: #ffd070; }   /* nicht der gleichnamige Shortcut */
.gd-ui [data-page="inventory"] [data-id="film"] { font-weight: bold; }
.gd-ui [data-ui="view-form"] input { background: #fff3d4; color: #192f37; }
.gd-ui button:focus-visible { outline: 3px solid #fff3aa; outline-offset: -4px; }
```

**Was gewinnt?** Engine-Standard → JSON-Vorgaben → normale Regeln aus deinem Stylesheet. Die Layers heißen `gd-engine` und `gd-content`; die Engine setzt sie selbst. Innerhalb deiner Datei gelten normale CSS-Spezifität und bei Gleichstand die spätere Regel. `layout` überschreibt die alten Positionsfelder, `compactLayout` überschreibt einzelne Layoutfelder bei höchstens 700 px Breite **oder** 480 px Höhe. Eigene Media Queries dürfen andere Grenzen verwenden. Für die Lese- und Tastaturreihenfolge die **JSON-Liste** umordnen; CSS-`order` ändert nur die Darstellung.

Die öffentlichen Variablen `--hud-surface`, `--hud-text`, `--hud-accent`, `--hud-font` erhalten ihre Vorgaben aus `hud.surface/text/accent/font` bzw. der geladenen `hud.fontAsset`. Du kannst sie auf `.gd-ui` oder einer Komponente überschreiben. Interne Inline-Werte sind nur Vorgaben; sie sind keine Schnittstelle. `[hidden]`, geschlossene Dialoge und die Reduktionsregel für die Menübewegung haben Vorrang. Nutze für Verfügbarkeit JSON, nicht `display` oder `pointer-events`.

### Öffentliche Selektoren (GUI-Vertrag 1.8)

`data-ui` benennt eine Komponente, `data-id` ein konkretes Element, `data-command` den eingebauten Befehl eines konfigurierten Buttons, `data-page` die aktive Seite. IDs sind **lokal zum Kontext**. Schreibe z. B. `[data-ui="actions"] [data-id="film"]` statt `#film`, `:nth-child(3)` oder eines deutschen Buttontexts.

| Bereich | Unterstützte Anker und Zustände |
|---|---|
| Bildschirm | `.gd-ui[data-ui="home"]`, `.gd-ui[data-ui="scene"]`; an der Szene `data-id="scene:…"`, `data-layout` (`flow` oder `overlay`), `data-paused` und `data-busy` (je `true`/`false`; `busy` bezeichnet die gesperrte Szeneninteraktion). `lang` gilt für den ganzen Bildschirm. |
| Szene und HUD | `data-ui="viewport"`, `toolbar`, `scene-title`, `menu-toggle`, `shortcuts`, `actions`, `status`, `alert`, `graphics-status`, `completion`. Aktionsbuttons tragen die Objekt-ID der Szene. Shortcuts und definierte Menüeinträge tragen die eigene Button-ID. `button-icon` ist das dekorative `<img>`. |
| Titel und Menü | `home-menu` bzw. `menu` enthalten `menu-heading`, `menu-items` und `menu-notice`. `data-page` ist bei definierten Hauptseiten `home` oder `pause`, sonst `root`; bei einer eigenen Unterseite deren ID. Das Pausenmenü und der Titel-Drawer (ab 1.9) haben `data-state` (`closed`, `opening`, `open`, `closing`), `[open]`, `::backdrop`, beim Laden `[aria-busy="true"]`. |
| Eingebaute Menüseiten | `data-page="chapters"`, `objectives`, `inventory`, `item`, `combine`, `hints`, `hint`, `slots`, `slot`, `audio`, `language`, `actions`, `verbs`, `confirm`. Inventarzeilen tragen die Slot-ID, `item`/`combine` zusätzlich `data-item` am Menü. Kapitelbuttons tragen die Kapitelreferenz, Sprachbuttons das Sprachkürzel. `data-ui="objectives"` benennt die Zielliste, `volume` den Lautstärkeregler. |
| Dialog | `data-ui="dialogue"` trägt Dialogreferenz als `data-id` und Knoten-ID als `data-page`; darin `speaker`, `line`, `dialogue-actions`. Antwortbuttons tragen die Choice-ID. Verkettete Zeilen und die Steuerung haben `next`, `cancel`, `menu`. |
| Inspektion und Formulare | `data-ui="view"` trägt Ansichtsreferenz und Seiten-ID. Darin `view-heading`, `view-text`, `view-media`, `view-tools`, `view-actions`, `view-form`. Zugriff z. B. über `[data-ui="view-form"] label`, `input`, `[data-id="submit"]`. Ansichtsbuttons tragen ihre Control-ID. |
| Interaktion | Native Selektoren wie `:hover`, `:focus-visible`, `:active`, `:enabled`, `:disabled`, `[hidden]`, `[aria-expanded="true"]`. Wichtige Aktionen müssen auch ohne Hover erkennbar sein. |

### Bilder, Schriften und CSS-Grenzen

- Die Datei gilt auf dem jeweils montierten `.gd-ui`-Bildschirm. `.gd-ui` bzw. `:scope` adressiert seine Wurzel; `body`, `html` oder das Studio sind keine Designflächen. CSS ändert das DOM-HUD, nicht die **im Canvas gezeichneten** Spielfiguren und Hotspots.
- Bilder immer aus der Registry: `background-image: url("asset:ui-ticket")`. Die Engine wählt die Sprachvariante und gibt die temporäre Bild-URL beim Wechsel des Pakets frei. Keine relativen Grafikpfade im CSS, externen URLs, `data:`-URLs, `@import` oder `@font-face`. Eine gebündelte Schrift wird als `font` registriert und mit `hud.fontAsset` ausgewählt.
- Unterstützt sind normale Stilregeln, Pseudoelemente, CSS-Variablen, Flex/Grid, `@media`, `@supports`, `@starting-style` und globale **innerhalb der Datei eindeutige** `@keyframes gd-name` auf oberster Ebene. Den Animationsnamen als Bezeichner schreiben; die Engine bindet ihn an das Paket. `@scope`/`@layer` nicht selbst um die Datei legen. Obergrenze: 128 KiB UTF-8. `!important` wird abgewiesen.
- Übliche Funktionen für Farbe, Verläufe, Maße, Transformationen, Filter und Animation sind zugelassen (z. B. `rgb`, `color-mix`, `linear-gradient`, `var`, `env`, `calc`, `clamp`, `minmax`, `repeat`, `translateX`, `cubic-bezier`, `drop-shadow`). Eine nicht unterstützte Funktion wird beim Preflight benannt. Für CSS-Eigenschaften und Werte gilt weiterhin die Unterstützung des jeweiligen Browsers.

## 5. Ausprobieren und Fehler finden

Aus dem Engine-Checkout mit einem **neuen** Ausgabeordner:

```sh
node tools/release.mjs web/content /tmp/mein-spiel-ui-v1
node tools/verify-release.mjs /tmp/mein-spiel-ui-v1
python3 -m http.server 8000 --bind 127.0.0.1 --directory /tmp/mein-spiel-ui-v1
```

Öffne `http://127.0.0.1:8000/`. Für die mitgelieferte Nachtschicht beim Bauen `web/content` durch `--nightshift` ersetzen. Der Export enthält das angemeldete CSS, seine registrierten Ressourcen und die Prüfergebnisse beider Sprachen, sofern beide deklariert sind. Ändere zum Weiterarbeiten die **Quelldateien im Content-Projekt** und baue in einen neuen Ordner.

| Symptom | Als Erstes prüfen |
|---|---|
| Standarddesign oder `LOAD.UNAVAILABLE` | Stimmt die Paketrevision? Steht `stylesheet` im `hud` der aktiven Game-Definition? Beginnt der Pfad am Paketstamm? In der Netzwerkansicht muss die CSS-Datei geladen werden. |
| `HUD.CSS`, `REF.MISSING`, `ASSET.TYPE` | Diagnose auf Dateiname, Zeile und Asset-ID prüfen. Ist die Grafik als `image` registriert? Bei `HUD.STYLESHEET` einen aktuellen Browser mit CSS-`@scope` verwenden. |
| Button fehlt | Ist die ID in `shortcuts` oder in der **aktiven** Seitenliste? Stimmen Kapitel, Szene, `visibleWhen`, verfügbarer Befehl und Sprachschlüssel? Bei `CAPABILITY.UNDECLARED` die Capability aus der Diagnose im Manifest deklarieren. |
| Regel trifft das falsche Element | Im DOM `data-ui`, `data-page` und `data-id` ansehen. Der gewählte Rucksack **im Menü** hat einen anderen Vorfahren als der Shortcut. Das Inventar ist eine **Seite** (`[data-page="inventory"]`). |
| Szene verschiebt sich oder ein Tap trifft nicht | `layout.mode`/`compactLayout` prüfen. Größenregeln für die GUI nicht pauschal auf alle `canvas` anwenden; keine transparente, bildschirmfüllende Shortcut-Fläche über die Szene legen. |

**Kurzer Spieltest:** Vom Titel per Tab/Enter starten. Das Menü mit **P** oder der Lasche öffnen, eine Ebene mit **Esc** zurückgehen und fortsetzen. Prüfe Fokus und Lesbarkeit, eine neu auftauchende Dialogantwort, einen Inventareintrag und ein Formular. Wiederhole auf einem schmalen Touch-Viewport und bei „Bewegung reduzieren“. Für die Lasche und häufige Aktionen mindestens 44 × 44 CSS-Pixel vorsehen. Der vollständige [GUI-Testnachweis](technical-acceptance.md#gui-contract-5111) nennt die automatisierten Prüfungen.
