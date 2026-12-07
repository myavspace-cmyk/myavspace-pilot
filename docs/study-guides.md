# MyAVSpace study guides: drafts for review

Draft for Kevin, Dec 7, 2026. Techs read these in the app before taking each skills quiz (Skills quiz → Study). They teach each topic the quiz covers without listing the questions. Mark up anything to change.

## A1 · Lead Audio Engineer

The A1 runs the audio for the show: mixes the room, keeps every mic clean and safe, and leads the audio crew. This guide covers what you need to know for the A1 quiz.

### 1. Feedback: catch it fast

Feedback is a loop: a mic picks up its own sound from a speaker and it builds into a ring or squeal.

When a mic starts to ring, act on that channel first. Bring its level down right away, then find the ringing frequency and cut it with a narrow EQ notch. Turning the whole system up or down just moves the problem around.

Prevent it before doors: ring out the system, keep mics behind the speakers, and coach presenters not to walk in front of the PA.

> Remember: Fix the one channel that's ringing, not the whole room.

### 2. Phantom power

Condenser mics and many DI boxes need power sent up the mic cable. That's phantom power, and the standard is +48 volts.

Turn phantom on and off with the channel muted, so you don't send a pop through the PA.

### 3. Gain staging

Gain staging means setting the level at each step (preamp, channel, bus, output) so the signal is strong and clean everywhere along the way.

Too little gain and you add noise when you turn it up later. Too much and it clips (distorts). Aim for a healthy level with room to spare for a presenter who suddenly gets loud. That spare room is called headroom.

### 4. Balanced lines

XLR mic cables are balanced: they carry the signal twice, one copy flipped. Noise picked up along the cable lands on both copies equally, and the input cancels it out.

That's why long runs across a ballroom use balanced lines, and why unbalanced cables (like a guitar cable) should stay short.

### 5. Wireless frequencies

Wireless mics share the air with TV stations and phone networks. Always scan the room and coordinate frequencies before the show.

In the US, part of the old TV band was sold to mobile carriers. Since July 2020, wireless mics can no longer use the 600 MHz band: 617–652 MHz and 663–698 MHz. Older gear tuned there has to be retuned or retired.

Keep a spare, coordinated frequency ready for a backup mic.

### 6. Remote presenters and mix-minus

When someone joins by video call, send them the program audio without their own voice in it. That's called a mix-minus.

If they get their own voice back, they hear a delayed echo of themselves and it can loop back into the room.

### 7. Delay speakers

In a long room, delay speakers fill the back. They must be delayed so their sound arrives together with the sound from the main PA, not ahead of it.

Sound travels roughly 1 foot per millisecond (a bit more than 1,100 feet per second). So a delay speaker 30 feet past the mains needs around 27–30 ms. Measure the distance and set the delay to match, then fine-tune by ear.

> Remember: Rule of thumb: about 1 ms per foot.

### 8. Filters and EQ

A high-pass filter (also called a low-cut) removes everything below a set frequency. On voices, it cleans up rumble, air handling noise and mic bumps without hurting the voice.

Use EQ to fix problems first (cut), then to shape tone (boost) only if needed.

### 9. Line check, then sound check

A line check comes first: confirm every input arrives at the console on the right channel and every output (mains, delays, monitors, record feed) works.

Sound check comes after: set levels and tone with the real presenters or performers.

### 10. Two mics, one voice

When two open mics pick up the same voice from different distances, the two signals arrive at slightly different times and cancel each other at some frequencies. That's comb filtering, and it sounds thin and hollow.

Keep only the mic that's in use open. If two people share a podium, ride the faders.

## A2 · Audio Technician

The A2 supports the A1: runs cable, mics presenters, manages wireless packs and batteries, and keeps the stage safe. This guide covers what you need for the A2 quiz.

### 1. Cable care

Coil mic and signal cables over-under: one loop the normal way, the next loop with a twist the opposite way. The cable lays out flat with no kinks and lasts much longer.

Never wrap cable around your elbow. It twists the wires inside and ruins the cable.

### 2. Placing a lav

Clip a lav at the center of the chest, about a hand's width below the chin (6–8 inches). It picks up the voice evenly when the presenter turns their head.

Keep it away from jewelry, lanyards, scarves and anything that rubs. Hide the cable under clothing and leave a little slack.

### 3. Before you hand over a pack

Put in fresh batteries, check the pack is on the right channel and matches its receiver, make sure it isn't muted, and do a quick talk test with the A1.

Label packs so you know which presenter has which mic.

### 4. Low battery mid-show

Don't walk onstage during a session. Tell the A1 on comms, get a fresh pack ready on the same channel, and swap at the next break or when the A1 says so.

Track battery hours on a sheet so this rarely happens.

### 5. XLR basics

An XLR has three pins: pin 1 is the shield (ground), pin 2 is hot (+), pin 3 is cold (−).

A broken pin 1 often shows up as hum or buzz, so test suspect cables before the show.

### 6. Speakon connectors

Speakon connectors carry high-power speaker level from an amplifier to a passive speaker. They lock in place and are built for that current.

Never use a mic cable for speaker level, and never plug a speaker line into a mic input.

### 7. DI boxes

A DI (direct input) box takes an unbalanced, instrument- or line-level signal, like a laptop or keyboard, and turns it into a balanced, mic-level signal the console can take over a long XLR run.

Many DIs have a ground-lift switch, which helps with hum.

### 8. Hum and ground loops

A laptop or playback device can add hum when it's grounded differently from the audio system. Fix it with a DI or an audio isolator and use the ground lift.

Never break or tape over the ground pin on a power plug. That ground is what keeps people from getting shocked.

> Remember: Safety first: the power ground stays.

### 9. Coaching presenters

Handheld: hold it a few inches from the mouth (about 2–4), pointed at the mouth, and keep it there when you turn your head.

Podium gooseneck: aim it at the mouth from about 6–12 inches away.

### 10. Comms language

"Hot" means a mic is live (unmuted) and the room can hear it. Treat every hot mic as if everyone is listening.

Keep comms short: who you're talking to, then what you need.

## V1 · Lead Video Engineer

The V1 runs video for the show: the switcher, the screens and projectors, cameras, recording and presenter playback. This guide covers what you need for the V1 quiz.

### 1. Resolutions

720p is 1280 × 720. 1080p is 1920 × 1080. 4K UHD is 3840 × 2160. The "p" means progressive: every line drawn every frame.

Set the whole chain (source, switcher, outputs, display) to one format where you can.

### 2. EDID

EDID is the information a display (or switcher input) sends back to a source to say which resolutions and formats it can take.

A laptop picks its output based on EDID. Managing EDID on the switcher keeps every presenter laptop outputting the same, correct format.

### 3. HDCP

HDCP is copy protection on some video (streaming services, Blu-ray). If any device in the chain doesn't support it, protected content shows black while everything else looks fine.

Ask presenters about protected video ahead of time and test it on the actual system.

### 4. Frame rates

North American video runs at 29.97 or 59.94 frames per second (often called 30 and 60). Europe uses 25 and 50.

Keep cameras, switcher and recorders on the same rate to avoid stutter.

### 5. Projector brightness

Projector brightness is rated in ANSI lumens. Bigger screens and brighter rooms need more lumens.

Flat panels and LED walls are rated in nits, which measures light from the screen itself.

### 6. Aspect ratio

16:9 is widescreen; 4:3 is the old square shape. Showing 4:3 on a 16:9 screen without stretching leaves bars on the left and right. That's called pillarboxing.

Bars top and bottom (wide content on a squarer screen) is letterboxing.

### 7. SDI vs HDMI

SDI runs much farther than HDMI (often 100 m or more, depending on the format), uses one coax cable, and has locking BNC connectors that don't pull out.

That's why cameras and long runs use SDI, and HDMI stays short or goes through an extender.

### 8. Switcher: preview and program

Program is what the audience sees right now. Preview is where you set up the next shot before you take it.

Always check preview before you cut, so mistakes never reach the screen.

### 9. Confidence monitors

Downstage confidence monitors face the presenter so they can see their current slide, next slide or notes, and a timer, without turning around to read the big screen.

### 10. Blending

Edge blending overlaps two or more projectors and fades the overlap so they make one seamless, extra-wide image.

It needs matched projectors and careful alignment and color matching.

## V2 · Video Technician

The V2 supports the V1: runs and dresses video cable, sets up projectors and screens, helps presenters connect, and runs record and cameras when asked. This guide covers what you need for the V2 quiz.

### 1. HDMI length

A standard passive HDMI cable is reliable to about 15 meters (50 feet). Longer runs need an active cable, an extender, fiber or HDBaseT.

### 2. HDBaseT

HDBaseT sends video (and often audio, control and power) over a single Cat6 cable, up to about 100 meters (328 feet). A transmitter goes at one end and a receiver at the other.

### 3. When a laptop shows nothing

Start simple: is the cable fully seated at both ends, is the right input selected, and is the laptop set to duplicate or extend its display?

On Windows, the Windows key + P opens the display mode menu. On a Mac, use System Settings → Displays.

Only after the simple checks should you reboot or swap gear, and tell the V1 what you're doing.

### 4. White balance

Different lights have different colors. White balance tells the camera what white looks like under the room's light, so skin tones and whites look natural.

### 5. Connectors

SDI uses BNC connectors: push and twist to lock. HDMI has no lock, so secure it with a strain relief or tie.

Cat6 (RJ45) carries network and HDBaseT.

### 6. Lens shift vs keystone

Keystone correction squeezes the picture digitally to fix a trapezoid shape, which softens the image and loses resolution.

Lens shift moves the image optically and keeps every pixel. Position the projector well and use lens shift first; keystone is the last resort.

### 7. Taping cable

Use gaff tape on carpet and floors. It holds well and comes off clean. Duct tape leaves sticky residue that venues will charge for.

Across walkways, use a cable ramp or tape the full width so nobody trips.

### 8. Scalers

A scaler converts a video signal from one resolution to another, so a source matches what the display or switcher needs.

### 9. Recording with sound

The recording should get its audio from the audio console (a clean mix sent to video), not from a camera mic. Ask the A1 for the record feed and check levels before doors.

### 10. Teamwork

Tell the V1 before you change anything on a live path. Label both ends of every cable you run.

## L1 · Lead Lighting Technician

The L1 leads lighting for the show: designs or follows the plot, programs and runs the console, manages power and safety, and leads the lighting crew. This guide covers what you need for the L1 quiz.

### 1. DMX universes

DMX sends control from the console to fixtures. One DMX universe has 512 channels. Big rigs use several universes.

### 2. DMX cabling

DMX runs as a daisy chain from fixture to fixture. Put a terminator (a 120-ohm resistor plug) at the end of each chain to stop the signal reflecting back and causing flicker.

Use proper 120-ohm DMX data cable. Mic cable looks the same but can cause glitches on longer runs.

### 3. Color temperature

Tungsten (old theatrical lamps) is about 3200 K, warm and orange. Daylight is about 5600 K, cooler and bluer.

Match color temperature across the stage, especially on camera.

### 4. Front light

The classic front-light angle for a presenter is about 45 degrees up and 45 degrees to each side, from two directions. It lights the face evenly with soft shadows.

Light from straight on flattens the face; light from too high puts the eyes in shadow.

### 5. DMX over a network

Art-Net and sACN carry DMX over Ethernet, so many universes can travel on one network cable to nodes near the fixtures.

### 6. LEDs on camera

LED fixtures dim by switching on and off very fast. Cameras can catch that as flicker or rolling bands.

Fix it by raising the fixture's refresh (PWM) rate, or by adjusting the camera's shutter or frame rate. Test on camera before the show.

### 7. Power math

Watts = volts × amps. A 20 A circuit at 120 V is 2,400 W, but for loads that run for hours you plan for only 80% of the breaker rating (1,920 W).

So divide 1,920 W by each fixture's draw to see how many fit on one circuit.

> Remember: Plan to 80% of the breaker.

### 8. Haze in venues

Haze can set off smoke detectors. Hotels and convention centers usually need notice, may isolate detectors, and may require a paid fire watch. Always get written approval before you run haze.

### 9. Uplighting

Uplighting puts fixtures on the floor at the base of the walls, aimed up to wash the walls with color. It's one of the most common looks in ballrooms.

### 10. Leading the crew

Walk the rig before power-up, confirm every hung fixture is safetied, and assign circuits so no breaker is overloaded.

## L2 · Lighting Technician

The L2 supports the L1: hangs, cables, addresses and focuses fixtures, and keeps the rig safe. This guide covers what you need for the L2 quiz.

### 1. Safety cables

Every hung fixture gets a safety cable in addition to its clamp, wrapped through the fixture and around the pipe or truss. If the clamp fails, the safety catches it.

> Remember: No safety, no hang.

### 2. Addressing fixtures

Each fixture's DMX start address must match where the console has it patched. Otherwise the console's controls move the wrong light.

A fixture uses a block of channels starting at its address. The next fixture starts right after that block: start address + channel count. For example, an 8-channel fixture at 1 uses 1–8, so the next starts at 9.

### 3. Truss safety

Stay clear when truss is going up or coming down. Never stand or walk under a moving load. Wear a hard hat in the work area.

### 4. Focusing

Focusing means aiming each light and setting its size, shape and edge so it hits exactly where the designer wants.

### 5. Gels and color correction

CTO (color temperature orange) warms light up toward tungsten. CTB (color temperature blue) cools it toward daylight.

### 6. Ladders

Set an extension ladder at a 4-to-1 angle: 1 foot out from the wall for every 4 feet of height. Keep three points of contact and have someone foot the ladder.

### 7. Moving heads

A moving head pans and tilts on its own, run from the console, and often changes color, gobo and focus too. Keep clear of its full swing when it's live.

### 8. Hot fixtures

Fixtures get very hot. Let them cool and wear gloves before you touch, focus or strike them.

### 9. Breakers

If a breaker trips as you add fixtures, the circuit is overloaded. Move some fixtures to another circuit and tell the L1.

Never tape a breaker on, swap in a bigger one, or keep resetting it.

### 10. Working with the L1

Confirm addresses and circuits with the L1's paperwork, and report any fixture that doesn't respond, so it can be fixed before focus.

## GAV · General AV Technician

The General AV tech runs breakout rooms and smaller sessions: projector and screen, laptop, mics and the presenter's needs, often on their own. This guide covers what you need for the GAV quiz.

### 1. Before each session

Check the basics that every presenter needs: their laptop shows on the screen, the mic works at a good level, and the clicker advances slides.

Do it before the room fills, then stay close for the first few minutes.

### 2. Clickers

If a clicker won't advance, check that its USB receiver is plugged in, the batteries are good, and PowerPoint (or the presentation app) is the active window on the laptop.

Keep spare batteries and a spare clicker in your kit.

### 3. Podium mics

Aim the gooseneck at the presenter's mouth from about 6–12 inches away. Remind them to stay at the podium or switch to a lav.

### 4. Feedback in a small room

If the podium mic squeals, bring the level down and make sure the mic isn't pointed toward a speaker. Speakers should be in front of the mics, facing the audience.

### 5. The reset between sessions

Close the last presenter's files, load the next deck, put in fresh batteries, and test the mic and screen again. Every session should start like the first one.

### 6. Cables and walkways

Tape cables down with gaff tape or run them under a cable ramp. Never leave loose cable where people walk, and don't use duct tape on venue floors.

### 7. Video with sound

If a presenter plays video, their laptop audio has to reach the room's sound system, through HDMI or an audio cable into the mixer. Test it before the session, not during.

### 8. Audience mics

Keep a Q&A mic muted until someone is speaking, then unmute. It stops bumps and side conversations from going through the room.

### 9. Adapters

Many laptops only have USB-C. Carry USB-C to HDMI adapters (and a Mini DisplayPort adapter for older Macs) so no presenter is stuck.

### 10. Projector setup

If the image is a trapezoid, move or level the projector first and use lens shift. Use keystone only as a last step, since it softens the picture.
