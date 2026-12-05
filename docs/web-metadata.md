# Browser title, icons and link previews — schema set 1.10.0

Set `manifest.schemaSet` to `"1.10.0"` and request API `{"major":1,"minMinor":10}` in `manifest.requires`, keeping the game's capability declarations. Put `web` in the **game definition** named by `manifest.entryGame`. No new gameplay capability is needed.

## Content contract for Studio

`game.web` and `game.web.share` are optional objects. All leaf values are **strings**. Text fields hold existing localisation keys; the selected translation must be non-empty text without parameters. Image fields hold `asset:<id>` references to registered assets of category `image`, never file paths or URLs.

| Field under `game.web` | Value | Used for / default if omitted |
|---|---|---|
| `tabTitle` | Text key | Browser tab. Defaults to the localised `game.title`. |
| `description` | Text key | Page description. Omitted from the head if unset. |
| `favicon` | Image ref | `<link rel="icon">`. No icon link if unset. |
| `appleTouchIcon` | Image ref | `<link rel="apple-touch-icon">`. Independent of `favicon`. |
| `share.title` | Text key | Open Graph and X/Twitter title. Defaults to `game.title`, **not** to the tab override. |
| `share.description` | Text key | Open Graph and X/Twitter description. Defaults to `web.description`; omitted if neither is set. |
| `share.image` | Image ref | Social preview image. Requires `share.imageAlt`. |
| `share.imageAlt` | Text key | Alternative text for the preview image. Requires `share.image`. |

A game with just `game.title` uses that one translation for the menu heading, tab and share title. When there is no non-empty game title, the default for tab and sharing is `GoldDOS Engine`. Older packages can be exported without changing their schema or definitions.

### Example game definition

```json
{
  "kind": "game",
  "id": "my-game",
  "entryChapter": "chapter:one",
  "chapters": ["chapter:one"],
  "title": "game.title",
  "web": {
    "description": "web.description",
    "favicon": "asset:icon",
    "appleTouchIcon": "asset:touch",
    "share": {
      "image": "asset:cover",
      "imageAlt": "web.cover-alt"
    }
  }
}
```

In the existing language tables, add e.g. `"game.title": "The Open Door"`, `"web.description": "A point-and-click adventure."` and `"web.cover-alt": "An open door in a stone wall."`. Translate the same keys for the other project languages. To give the tab a shorter name, add `"tabTitle": "web.short-title"` and its translation; no other field needs changing.

Entries for the package's asset registry:

```json
{
  "asset:icon":  {"category":"image","variants":[{"path":"images/icon.png"}]},
  "asset:touch": {"category":"image","variants":[{"path":"images/touch.png"}]},
  "asset:cover": {"category":"image","variants":[{"path":"images/cover.png"}]}
}
```

Supply those files in the Content Project. The normal image formats and language-variant selection apply. PNG works for all three uses; PNG or JPEG is a good choice for share images. Naming a web asset makes it a package dependency for preflight/export, not a scene preload.

## Export contract

```sh
# Portable: the same directory can be served at different origins and URL prefixes.
node tools/release.mjs /path/to/content /path/to/new-site

# Public: additionally identify the canonical page and absolute preview image.
node tools/release.mjs /path/to/content /path/to/new-public-site \
  --public-url https://example.org/games/door/

node tools/verify-release.mjs /path/to/new-public-site
```

Studio can call the same Node API:

```js
import {buildRelease} from './tools/release.mjs';
import {verifyRelease} from './tools/verify-release.mjs';

const {out} = await buildRelease(contentDirectory, newOutputDirectory, {publicUrl});
await verifyRelease(out);
```

Omit the third argument (or leave `publicUrl` undefined) for a portable export. Otherwise `publicUrl` is an absolute `http://` or `https://` **string** without credentials, query or fragment. A directory address gets a trailing `/` if needed; an explicit final `/index.html` is also supported. Use the game's complete public path, not just the domain. The exporter never contacts that address or infers one from the build environment.

| Generated in `index.html` | Portable export | With `--public-url` |
|---|---|---|
| `<title>`, HTML `lang`, description and icon links | Project default language; icon paths relative to `./content/` | Same |
| `og:type`, `og:title`, `twitter:title`, descriptions where available | Yes | Yes |
| `canonical`, `og:url` | Omitted | Public game URL |
| `og:image`, `twitter:image` and their `:alt` tags | Omitted | When configured; e.g. `https://example.org/games/door/content/images/cover.png` |
| `twitter:card` | `summary` | `summary_large_image` with a preview image, otherwise `summary` |

Both modes write **one** root `index.html` from the Engine's template, with escaped metadata in its initial HTML and relative runtime, stylesheet, icon and game resources. `release.json` hashes the actual generated bytes. It records the normalised `publicUrl` only for a public export. Building requires a new output directory; deploy its contents as a unit.

**Language after loading:** Static link previews always describe the project default language. When the game starts (including `?lang=…` or direct chapter entry), and after a successful language switch, the browser tab and document `lang` follow the active package language. The social tags stay as exported. Serving `web/` directly is enough to try a tab-title change; build the release to check static tags and icons.
