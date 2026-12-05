# SpotKick 3D rebuild

## Target

A browser-first football game at the SpotKick link. Mobile Chrome, mobile Safari and desktop players use the same match. The gameplay client uses Babylon.js. Vercel hosts it, Express on Render serves online APIs, and MongoDB stores account and match data.

The recordings set the match standard. A stadium surrounds open play. Players run on alternating planted feet, touch the ball at the moment of a pass or shot, and move into support off the ball. The keeper gets into position, catches or deflects shots, and distributes a held ball. The camera frames the action and nearby passing lanes. Movement and actions work together on touch. Your player selection follows possession and passing automatically.

## Process and acceptance

1. **Browser foundation.** Keep the current game available while developing at `/play`. Run the existing football simulation in Babylon.js, add a stadium, a tracking camera, and touch and keyboard controls. Check that both inputs work together and that a match can reach full time.
2. **Animation and match feel.** Replace development figures with original rigged player assets. Check foot planting, transitions, dribbling, shot contact, catches, and keeper distribution at actual phone size. Profile download size and framerate on mobile Chrome and Safari.
3. **Match presentation.** Build the lineup reveal, kickoffs, set-piece cameras, goal celebrations and replays, halftime, and the full-time result into the same client. Verify both halves and each restart.
4. **Free invites, then wagered matches.** Add server-authoritative live multiplayer with reconnect and input validation. Test complete free matches with two devices. Verify the server result and settlement path before exposing wagering in the new client.

The browser foundation uses procedural stadium geometry and articulated development figures. Those make the controls and camera testable while the final character and animation assets are being built.

## First build

Run `npm ci` in the `frontend` directory and use the existing frontend build with `SPOTKICK_API_ORIGIN` set. On Vercel, open `/play`. For a basic local static server, serve `frontend/dist` and open `/football-3d.html`. On desktop, use WASD or the arrows to move, Shift to sprint, J to pass, K to shoot or slide, and L for a through ball. On touch, the stick and action buttons track separate pointers.

Verified in WebGL with an emulated landscape Chrome viewport. The joystick stayed active during a kickoff pass, and pause and resume restored control. Phone GPU performance, Safari, full-time flow in the 3D client, and online matches still need verification. The initial Babylon.js bundle is roughly 9 MB uncompressed. Bundle reduction and measured phone performance are part of the animation and match-feel milestone.

## Player asset

`frontend/public/assets/spotkick-athlete.glb` adapts the CC0 MakeHuman/MPFB male model and authored locomotion clips published with [vsim](https://github.com/kunalkushwaha/vsim/blob/main/docs/guides/blender-characters.md). SpotKick adds jersey, shorts, sock and boot materials to the skinned mesh and supplies kit colors at runtime. The model represents a generic footballer in each kit.

The stadium's occupied seating bays use `assets/stadium-supporters.jpg`, an original generated crowd texture arranged in four strips. Jerseys and socks use `assets/football-kit-weave.jpg`, an original generated monochrome sports-fabric texture tinted for each team. The penalty renderer drives the skinned arm and foot joints from the presentation timeline, with shot resolution still owned by the existing match rules.

The match athlete GLB is converted from [GameMog's athlete and football motion packs](https://gamemog.com/library), using its MakeHuman CC0 cloth and body assets. Only the listed locomotion and football clips are included. The motion data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
