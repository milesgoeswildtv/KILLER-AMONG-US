# LØCKDØWN performance engineering

## Play and reproduce

The prebuilt archive launches with Node.js 22 or newer. Run this from the archive root and open http://localhost:3000/realtime/.

```sh
node prototypes/vertical-slice-001/realtime/server/http.js
```

The hosted owner preview can serve the optimized client on a separate path against the existing compatible match API. The standalone archive runs the optimized authoritative server as well. The game still uses six seats, a 25 Hz authoritative step, and scheduled input/snapshot polls independent of presentation. The 30-degree camera, movement and server-scoped information rules are preserved.

In Settings, choose Auto, Compatibility, Performance, Balanced, Ultra or Custom. Compatibility selects a 30 FPS cap. The other presets leave frame delivery at display refresh by default. Custom exposes explicit caps through 240 FPS when the display and browser can deliver them. The render scale and DPR control only the 3D canvas. Asset preparation is available in a secure browser context before joining a match. It verifies a versioned package of static assets. An online match server is required.

Use `?dev=1` and open Performance overlay from Settings or press F3. Export report downloads JSON with the current measurements, settings, resource estimates and connection round-trip time. The overlay excludes other players' private information.

From the prototype directory:

```sh
npm ci
npm run build:realtime
npm run test:realtime
node realtime/performance/run-browser.mjs /tmp/lockdown-render.json
```

The renderer harness uses the actual game renderer with deterministic presentation snapshots. Casino tests use one, two or six animated GLB actors. Other scenes exercise Workshop generator repair, blackout, fire and smoke, the Underbelly, gate movement, Lockdown and a scripted sweep across the nine rooms. Set `LOCKDOWN_VIEWPORT=touch` for landscape touch emulation, `LOCKDOWN_SCENES` for a comma-separated scene list, `LOCKDOWN_SAMPLE_MS` for duration, `LOCKDOWN_LOD` for model experiments and `LOCKDOWN_FLASH_BUDGET=3` for the additional spotlight stress case. An 1,800,000 ms sample is suitable for a thirty-minute renderer soak on a lab device. Keep a matching preset and fixed resolution throughout a comparison.

`run-core.mjs` compares deterministic movement and sight queries and runs the 30-minute server clock to completion. Pass the path to the **prototype directory** in the extracted V0.3–V0.4 baseline and a JSON output path. The clock advances at the original step size without a wall-clock delay.

```sh
node realtime/performance/run-core.mjs /path/to/baseline/prototypes/vertical-slice-001 /tmp/lockdown-core.json
```

The real mixed-device browser test is `realtime/tests/browser.mjs` with a running local build. It uses two rendered browsers and four authenticated protocol-controlled seats. `verify-playable.mjs` exercises the packaged UI, performance export, static package verification, compressed texture loading and WebGL context recovery against its own local server.

## Experimental backend

Use the isolated `experiment/high-fps-webgpu` branch. Run `LOCKDOWN_API=webgpu LOCKDOWN_GPU_PROBE=1 node realtime/performance/run-browser.mjs /tmp/webgpu.json`. The adapter refuses Three.js's automatic WebGL fallback. The browser flags are diagnostic flags for the Cloud Linux software adapter. Use normal browser configuration for physical-device measurements. Run the same fixture and dimensions with `LOCKDOWN_API=webgl` for comparisons. Record the adapter and examine output frames alongside timing.

The standalone asset preparation code is a testable handoff for the separate CRASHØUT NETWØRK PWA. Use one update owner per service-worker scope when integrating. The generated `lockdown-package.json` contains each file's size and SHA-256, plus a release digest. Static package traffic is isolated from lobby and gameplay API traffic. New service-worker versions use the browser's waiting lifecycle.

## Asset encoder

The current compressed tier uses Basis Universal 1.16.4 UASTC with Zstandard and generated mipmaps. The original WebP/PNG assets remain the standard tier. The transcoder is copied from the project's Three.js dependency at build time. `basisu` and Pillow are authoring tools only.

Convert the source marble WebP to lossless PNG first. Encode source images with:

```sh
basisu -ktx2 -uastc -uastc_level 2 -uastc_rdo_l .65 -mipmap -y_flip -file SOURCE.png -output_file OUTPUT.ktx2
```

The `-y_flip` preserves the existing TextureLoader orientation for these standalone textures. GLB-authored texture coordinates use the GLTFLoader conventions and need separate validation. Inspect alpha edges across atlas tiles and test the fallback tier before approving new assets.
