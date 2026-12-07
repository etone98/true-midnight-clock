# True Midnight Clock

A Plasma 6 panel widget for a clock where **0:00 is the exact midpoint between sunset and sunrise** at your location.

```
12/6/26 17:42          <- panel: date, then true time (HH:MM)
Sunset at 16:37 (system 4:11 PM)    <- hover tooltip / click popup
```

## How the clock works

- **Sunrise/sunset** use the standard convention (Sun's upper edge at the horizon, with refraction), computed offline from your latitude and longitude with the NOAA solar equations.
- **True midnight** is the midpoint between a sunset and the following sunrise. **True noon** (12:00) lands close to the midpoint of sunrise and sunset, but not exactly, because day length changes through the day.
- **Hours are normal length.** Each stretch from one true midnight to the next is divided into 24 equal hours. That stretch is within about a minute of 24 h all year at mid-latitudes, so the clock is effectively system time plus an offset that drifts slowly. Because it is divided evenly, **the reset at 0:00 is perfectly smooth** (no jump; each true second is a fraction of a percent longer or shorter than a system second).
- **The date rolls over at true midnight**, so the date always matches the clock beside it. (In winter at US longitudes true midnight falls a little *before* system midnight.)
- **Polar regions:** when the Sun doesn't rise or set, midnight falls back to the Sun's lowest point (midway between the surrounding solar noons).
- **Hover or click** shows the next sunrise or sunset on the true clock and your system clock, e.g. `Sunset at 16:37 (system 4:11 PM)`.
- Font and colors follow your Plasma theme. The panel text is date + time on one line in a horizontal panel, and stacked in a vertical panel.

## Requirements

Fedora KDE with Plasma 6. Everything needed to run it is part of a normal Plasma install. Optional tools:

```bash
sudo dnf install plasma-sdk    # plasmoidviewer, for testing without installing
sudo dnf install nodejs        # only to run the solar-math tests
```

## Install

```bash
cd true-midnight-clock
bash install.sh                # installs (or upgrades) to ~/.local/share/plasma/plasmoids/
```

Then right-click your panel → **Add or Manage Widgets** → search **True Midnight Clock** → drag it onto the panel. If it doesn't appear in the list, run `bash install.sh restart-shell` and look again. After upgrading to a newer version, always run `restart-shell`; plasmashell caches widget code.

Other commands: `bash install.sh uninstall`, `bash install.sh test` (opens it in plasmoidviewer so you can see QML errors in the terminal), `bash install.sh restart-shell`.

## Set your location

Right-click the widget → **Configure True Midnight Clock…**

| Method | How |
| --- | --- |
| **ZIP code** (US) | Type a 5-digit ZIP → **Look up** → **Apply**. Needs internet **once**; the coordinates are then saved and the widget never uses the network again. Only the ZIP code is sent, to api.zippopotam.us. ZIP centroids are accurate to a few miles, which moves sunrise/sunset by well under a minute. |
| **Detect automatically** | Asks GeoClue (the system location service) → **Apply**. See troubleshooting below if it fails. |
| **Manual coordinates** | Type latitude and longitude (west longitudes are negative) → **Apply**. |

All three just set a latitude/longitude, so you can mix them: look up a ZIP, then nudge the coordinates by hand if you like. You can also pick the date format here (`M/D/YY` → `12/6/26`, or `DD Mon YYYY` → `06 Dec 2026`).

Until a location is set, the panel shows "Set location".

## Tests

```bash
node tests/test_truetime.js     # 17 tests of the solar math and clock behaviour
python3 tests/check_package.py  # 46 static checks (JSON/XML, config keys, bracket balance...)
```

The Node tests load the real `contents/code/truetime.js` and check: sunrise/sunset against published tables and against an independent ephemeris + root-finder (agreement within seconds, 12 places × 52 dates incl. the date line and high latitudes), that 0:00 is exactly the sunset/sunrise midpoint, that the clock never jumps, that each calendar date appears exactly once all year through both DST changes, polar day/night handling, and timer scheduling.

## Troubleshooting

**The widget is blank, or the add-widget list is empty.** Run `bash install.sh test` and read the terminal output for QML errors. Or watch the live shell log: `journalctl --user -u plasma-plasmashell -f` (or run `plasmashell --replace` from a terminal and watch its output).

**ZIP lookup fails.** Check the service from a terminal:
```bash
curl -s https://api.zippopotam.us/us/90210
```
You should get JSON containing `"places"` with `"latitude"` and `"longitude"`. If that works but the widget's lookup doesn't, tell me the status message it shows. Either way, manual coordinates always work.

**"Detect automatically" says access was denied.** GeoClue only answers apps it has been told to trust, and desktops without a GeoClue agent make that your job. Add a drop-in file:
```bash
sudo tee /etc/geoclue/conf.d/90-true-midnight-clock.conf <<'EOF'
[plasmashell]
allowed=true
system=true
users=
EOF
sudo systemctl restart geoclue
```
`plasmashell` is my best guess at the ID GeoClue sees for this widget. If it still says denied, `journalctl -u geoclue -b` will show the exact ID it rejected; use that as the `[section name]`. If detection reports no service at all, check `systemctl status geoclue` and that `qt6-qtpositioning` is installed. Location accuracy and availability then depend on GeoClue itself, which on a desktop without GPS is often coarse. The ZIP method is the dependable one.

**The text looks too small or too large in the panel.** The widget uses your system's default font size and only shrinks it if the panel is too tight. To change that, edit `CompactRepresentation.qml` (`PlasmaComponents.Label` near the bottom) and add a `font.pointSize` line, then `bash install.sh` and `bash install.sh restart-shell`.

**Rename the widget / use your own ID.** The ID `local.truemidnightclock` appears in three places: the folder name, `"Id"` in `metadata.json`, and `ID=` in `install.sh`. Change all three together.

## Layout

```
local.truemidnightclock/          the widget (this folder is what gets installed)
  metadata.json
  contents/
    code/truetime.js              solar math + clock logic (pure JS, no dependencies)
    config/main.xml               saved settings (schema)
    config/config.qml             settings dialog category
    ui/main.qml                   state, once-per-minute timer, date format, tooltip text
    ui/CompactRepresentation.qml  what appears in the panel
    ui/FullRepresentation.qml     popup on click
    ui/configGeneral.qml          settings page (ZIP, GeoClue, coordinates, date format)
tests/                            Node + static checks
install.sh                        install / upgrade / uninstall / test / restart helper
```
