# Changelog

## 0.2.8

- Tapping themes quickly, or switching a light off right after picking one, now always leaves the lights showing your last choice. Before, a light could keep playing the earlier animation, or turn back on.
- Changing brightness right after picking a theme no longer dims the lights twice.
- After Lightweave restarts (for example after an update), a schedule that should be on wins over what each light showed before.
- The brightness slider keeps up with changes made elsewhere, even after a drag that turned into a scroll.
- With a light Home Assistant theme, the light previews sit on a soft light strip instead of a black bar.

## 0.2.7

- Inside Home Assistant on a wide screen with its sidebar showing, the Lightweave title bar (with All on/off) is back. On phones it stays hidden.
- Turning a light on now says so when the light can't be reached, instead of the switch quietly flipping back. All on/off does the same.
- Failed saves and deletes show an error instead of nothing happening.
- Removing a light takes it out of your schedules. A schedule that was only for that light is switched off until you pick lights for it, so it never turns on every light by surprise.
- Lightweave's saved data is protected: if the file can't be read, it's kept aside rather than overwritten.
- Home Assistant WLED devices with a bad address no longer hide the others in the import list.

## 0.2.6

- Inside Home Assistant, Lightweave uses Home Assistant's own fonts and text sizes, so it looks at home there and fits more on screen.
- Inside Home Assistant, the Lightweave title bar is gone. The All on/off button is now on the Lights tab, next to Controllers.

## 0.2.5

- Switches that are off are visible again with Home Assistant themes.
- On phones, the bottom bar inside Home Assistant no longer has an extra gap beneath it.

## 0.2.4

- Inside Home Assistant, Lightweave now uses the colors of your active Home Assistant theme, light or dark, and follows it when you switch. Opened outside Home Assistant, it keeps its own colors.

## 0.2.3

- Sound reactive patterns react much more clearly: lights go dark between sounds instead of resting on the second color, and every effect gets its own tuned settings.
- New Bass Burst and Bass Stream effects fire on bass hits rather than on overall loudness. Neon Pulse and Monster Splash now use them.
- Sound patterns with two or three colors save their colors as a custom palette on the WLED controller, which shows up in WLED's palette list.
- Party Meter is now green and yellow, and Canada Beat is gone.

## 0.2.2

- Lights with their own microphone can now turn audio reactive off (and back on) in their settings.
- A light getting sound from another WLED can always be switched off, even when that WLED isn't in Lightweave.

## 0.2.1

- Lightweave now shows in the sidebar for every Home Assistant user, not just administrators.

## 0.2.0

- First Home Assistant release: opens in the sidebar, adds WLED controllers from Home Assistant, and uses Home Assistant's home location and time zone.
