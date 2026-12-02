# Weekend camera test (hardware spike)

**Who this is for:** you, the DM. No programming and no command line.
**Time:** one afternoon for the basic test, plus another one if you also try the infrared (IR) setup.
**Why:** the trickiest part of this project is getting a camera above the
table to recognise your miniatures *while a map is projected on top of them*.
Before we build anything for that, we want real photos and videos from your
table so the design is based on facts, not guesses.

You are not judging the software here. There isn't any yet. You are
collecting evidence. Clear photos and short videos are worth more than notes.

---

## What you'll find out

1. Can a camera see small printed black-and-white squares ("markers") on the
   table while a **moving** map is projected over them?
2. How much does a **miniature standing on or next to a marker hide it** from the camera above?
3. *(Optional)* With an infrared camera, does the projected map
   **disappear** from the camera picture, leaving only the markers?

---

## Part 0: What you need

**For the basic test**

- The table, and a projector **or** a TV laid flat. Anything that can show a video on the table.
- A webcam on a stand or arm looking straight down at the table, roughly 1 m above it. A Logitech C920 or Brio is ideal (see the hardware list in `docs/ARCHITECTURE.md` §8). A phone on an overhead phone holder works for the first try.
- The Windows PC that will run the table, with the webcam plugged in.
- A printer, plain white paper, scissors and a ruler.
- 3–4 painted miniatures: one small (25 mm base), one tall or with wide arms/weapons, one large (50 mm base) if you have one.
- An animated battle map video (any looping MP4 from your collection), plus one bright static map image.

**For the IR test (optional, only after the basic test)**

The IR parts from the hardware list:
- a camera *without* an IR-cut filter
- an 850 nm pass filter for it
- an 850 nm IR light

---

## Part 1: Print the markers (15 minutes)

1. Open **https://chev.me/arucogen/** in your web browser. It's a free marker generator.
2. Set **Dictionary** to **4x4 (50, 100, 250, 1000)**.
3. Make four markers, one at a time, and save or print each:

   | Marker ID | Size (mm) |
   | --- | --- |
   | 0 | 10 |
   | 1 | 15 |
   | 2 | 20 |
   | 3 | 25 |

4. Print with **scale 100 % / "actual size"** (not "fit to page").
5. Measure each printed square with a ruler. The black square should match the size you typed, within 1 mm. If it doesn't, check the scale setting and print again.
6. Cut them out, leaving a **white border at least as wide as one black cell** around each marker. The white border matters: the camera needs it to find the square.
7. Print a second set of all four. You'll use one set flat on the table and one set for the miniature tests.

Write the marker number on the back of each in pencil.

---

## Part 2: Set up (30 minutes)

1. **Projector or TV:** show your animated map, full screen, covering the table.
2. **Camera:** mount it looking straight down, roughly over the middle of the table, so its picture shows the whole play area.
3. On the Windows PC open the **Camera** app (Start menu → type "Camera").
   - Click the settings gear and turn on the **highest video resolution** your camera offers.
   - If there is a "Pro mode" or manual focus/exposure option, keep it on auto for now.
4. **Room lighting:** set it the way you'd play, e.g. lights dimmed. Write it down ("ceiling lights off, one lamp on").
5. Take one photo of the empty table with the map on. Name it `00-setup.jpg` (see "Saving your files" below).

---

## Part 3: Basic marker test (1–2 hours)

For each test below, record a **10-second video** in the Camera app, and also take a still photo.

| Test | What to do | File name |
| --- | --- | --- |
| A1 | All four markers flat on the table, spread out, **static bright map** projected | `A1-static-map` |
| A2 | Same markers, **animated map** projected | `A2-animated-map` |
| A3 | Animated map, room lights **on** | `A3-lights-on` |
| A4 | Animated map; move each marker slowly across the table with a pencil (not your hand) | `A4-moving` |
| A5 | Animated map; wave your hand over the markers for a few seconds, then take it away | `A5-hand` |
| A6 | Put a **solid white rectangle** on screen (or a plain white image) instead of the map, markers on the table | `A6-white` |

**What to note for each** (a quick yes/no is fine):

- Can **you** clearly see the black-and-white pattern of each marker on the computer screen in the Camera app? Zoom in on the photo to check.
- Which is the **smallest** marker that still looks sharp?
- Does the picture flicker or show moving stripes? That is a clash between the camera and the projector.

---

## Part 4: Miniatures and markers (1 hour)

The big question: from directly above, a miniature hides most of its own base.
Try where a marker could go so the camera still sees it.

For each idea, use your **15 mm and 20 mm markers**, the animated map projected, and take a photo + 5-second video.

| Test | Marker placement | File name |
| --- | --- | --- |
| B1 | Marker **under** the mini's base (just to confirm it's hidden) | `B1-under` |
| B2 | Mini standing **on top of** a marker that is bigger than its base | `B2-on-top` |
| B3 | Marker on a small **card next to** the mini, touching the base | `B3-beside` |
| B4 | Marker glued or blu-tacked onto the **top of the mini's head**, or on a small flag, if any of your minis allow it | `B4-on-top-of-mini` |
| B5 | A 25 mm mini placed on a **larger base or washer** (e.g. 40 mm) with the marker printed as a **ring around** it | `B5-ring` |
| B6 | Your **tallest** mini next to a marker; walk around and take one photo from where the camera is | `B6-tall` |

For each, note: **how much of the marker can you see** in the camera picture?
"All", "most", "half" or "none".

---

## Part 5 (optional): Infrared test (1–2 hours)

Only do this if Part 3 or Part 4 looked poor, or if you're curious.

**Why it might work:** projectors put out almost no infrared light. A camera
that only sees infrared would hardly see the projected map at all, while an
infrared lamp lights up the markers.

1. **Check the camera really sees infrared.**
   - Open the Camera app with the IR camera.
   - Point a TV remote at it and press any button.
   - If you see the remote's tip light up on screen, the camera sees infrared. If not, the camera still has an IR-cut filter and this test won't work with it.
2. Fit the **850 nm filter** over the lens. The picture will look dark red or black-and-white. That's normal.
3. Switch on the **850 nm IR light** and aim it at the table from above or from the side.
   - Safety: don't stare into it from close up. These lamps are designed for security cameras and are safe at normal distances.
4. Repeat tests **A2, A5 and B3** with the animated map. Name the files `IR-A2`, `IR-A5`, `IR-B3`.
5. Note: **can you still see the projected map** in the camera picture? Are the markers clear?

---

## Saving your files

- Make a folder on the PC's desktop called **`spike-YYYY-MM-DD`**, using the test date.
- The Windows Camera app saves to **Pictures → Camera Roll**. After each test, move the photo and video into your folder and rename them as in the tables (e.g. `A2-animated-map.mp4`).
- Copy the whole folder to a USB stick or cloud drive.
- Tell me where it is in the next session. The files will be added to the project as `fixtures/recordings/`, and become the test videos for the tracking software.

---

## Writing down the results

Copy this into a note or email, fill it in, and share it at the start of the
next session. It will become `docs/testing/spike-results.md`.

```
Date:
Camera model and resolution used:
Projector or TV model:
Camera height above table (cm):
Projector height above table (cm), if a projector:
Room lighting:

Part 3 — smallest marker that looks sharp: (10 / 15 / 20 / 25 mm)
  A1 static map:   markers visible? 
  A2 animated map: markers visible?
  A3 lights on:    markers visible?
  A4 moving:       blurry while moving? 
  A5 hand:         anything odd?
  A6 white:        markers visible?
  Flicker or stripes in the video? 

Part 4 — how much of the marker is visible (all / most / half / none):
  B1 under:  
  B2 on top: 
  B3 beside: 
  B4 on mini:
  B5 ring:   
  B6 tall:   
  Which placement would you be happy to use on all your minis?

Part 5 (IR) — done? 
  Remote control visible on camera? 
  Projected map visible in IR picture? (clearly / faintly / not at all)
  Markers clear? 

Anything else you noticed:
```

---

## What happens next

- Step **0.3** builds a small tool, included in the normal Windows app download, that draws a box around every marker it recognises live and counts how often each one is found. Then you won't need to judge by eye.
- Your recordings from this weekend are re-run through that tool, so nothing you record now is wasted.
- Based on what you find, Milestone 3 uses one of:
  - visible markers (and where they go on the minis)
  - the infrared setup
  - the fallback of tracking bases with small built-in IR lights
