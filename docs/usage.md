# App Usage Guide

This guide explains how the app is meant to work in its current development state.

## Onboarding

On first launch, the app opens the Welcome tab. It does not request camera permission during Welcome.

The onboarding screen includes:

- a welcome message
- language switching
- a button to continue into the app

Continue opens the Me tab when no body photo is set, or Wardrobe when a photo is already set. On Me, choose a body photo from your library, then open Wardrobe using the tab bar. Returning users enter Me or Wardrobe according to whether a body photo is set; Welcome remains available as a reference tab without the first-run Continue button.

## Wardrobe screen

The wardrobe screen is the main home experience.

You can:

- search for garments by name or tags
- filter by category
- filter by color
- refresh the list
- open an item detail view
- launch a try-on session from a garment card
- add a new garment using the floating plus button

If the wardrobe is empty, the app prompts the user to add their first item.

## Capture and import

From the add-item flow, the user can:

- choose a photo from the device library
- take a new photo with the camera on iOS/Android (permission is requested when using the camera)
- provide an optional category hint for the item

The inserted record is stored locally and then shows up in the wardrobe view.

## Studio / try-on screen

The studio is where the user places a garment over a body photo.

Available controls include:

- drag to reposition the garment
- scale controls to resize it
- rotation controls to angle it
- opacity adjustment
- reset to auto-placement if pose detection has placed it
- save a look record with its transform and exported image
- download the composition on web, or open the native share sheet

On **web**, export composites the body photo and transformed garment into a JPEG.
On **iOS/Android**, export currently produces a garment-only JPEG, not the
body-and-garment preview shown in Studio. The look still stores its transform,
but native sharing does not export the composed preview.

### Pose behavior

When a pose model is available, the app can estimate keypoints and auto-place the garment based on the detected body pose.

The banner means automatic placement did not succeed; drag, scale and rotate the garment manually. On iOS and Android this is currently expected, because pose detection is web-only. On web, try a clear, well-lit body photo with the relevant body parts visible. If it persists, the model may not have loaded: developers should ensure the bundled model is staged as described in [dev-setup.md](dev-setup.md). Automatic placement can still be unavailable if the browser cannot run the model or no usable pose is detected.

## Catalog and looks

The app also includes supporting areas for:

- catalog browsing
- saved looks or recent try-on results
- stacking multiple saved transformations if needed in later milestones

## Suggested user flow

A good first test flow is:

1. Open the app
2. Read Welcome and tap Continue
3. On Me, choose a body photo if none is set, then open Wardrobe
4. Add a garment image and confirm the image review
5. Tap Try on on a garment
6. Use the studio to position it
7. Save the result

## Notes for current development

This is a development build, so not every polished interaction is final. Some flows are intentionally minimal and some roadmap features are still pending. The plan documents under [Plans](../Plans) describe the intended milestones and implementation order.
