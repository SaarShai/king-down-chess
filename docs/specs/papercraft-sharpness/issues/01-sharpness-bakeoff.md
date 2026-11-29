# 01 — Character-art sharpness bakeoff (?sharp=a|b|c|d|e)

Type: prototype
Status: ready-for-human

Owner request (2026-11-29): five URL-gated sharpness options for the papercraft figures, with live proof on a 3x phone and a 2x desktop, so the owner can choose one. `a`, the default, is the board as it was.

## Options

- `a`: as it was. Phone DPR cap 2, anisotropy 8, GPU box mips, tooth 0.30, front normal scale 0.55.
- `b`: phone DPR cap 3, the GPU's most anisotropy, LOD bias -0.65, a 5-tap CAS 0.55 on the painted figure, figure tooth 0.12, front normal scale 0.32.
- `c`: `b` without CAS and bias; a CPU mip chain (Lanczos 2:1 per level, unsharp mask 0/25/40/50 %, premultiplied linear light).
- `d`: `b` with CAS 0.35, bias -0.45, and local contrast on the decoded frame.
- `e`: `c`'s mips, `d`'s local contrast, and CAS 0.30. Alpha is never sharpened.

## Plan

- [x] `src/render/papercraft/Sharpness.ts` and its tests; the DPR rule in `DeviceTier.ts`; the shader and the cache in `AnimatedPaperPiece.ts`.
- [x] Live capture and sheets in `labs/render-bakeoff/review/27-character-sharpness-options/` (the capture tools are now in `30-final-combined-sharpness-and-phone-board/_work/`).
- [x] The owner chose `e` (2026-11-29), on the phone and the desktop.
- [x] `e` is the default and runs on the GPU only: the CPU mip chain and the CPU local contrast are gone. `?sharp=a` stays for QA; `b`–`d` are gone.
- [ ] The owner approves the final render (`30-final-combined-sharpness-and-phone-board/`).

## Results

- Chromium (ANGLE Metal) and WebKit: 0 console errors, 0 WebGL warnings, `gl.getError()` 0, 0 draws at rest, in all 20 shots.
- The 768x512 runtime frames get the full 10-level chain (3x2, then 1x1) in `c` and `e`.
- Sprite GPU memory does not change. The phone drawing buffer goes from 748x802 to 1122x1203 (x2.25) in `b`–`e`.

## Comments

2026-11-29, landing `e`: the front shader does the local contrast (perceptual-luma shadow lift and midtone clarity; the wide blur is a coarser mip, rgb / a, so the transparent ground pulls no halo in) and the 5-tap CAS. The constants were tuned live against the approved `05-option-e-combined-*` shots, same game and camera: mean figure luma within 0.1 of 255, edge contrast within 0.2 %, on a 3x phone and a 2x desktop. A negative LOD bias (-0.55) made the figures 10–16 % crisper and darker than `e`, so the bias is 0. CPU prep of a 768x512 frame: 0–0.05 ms (it was 73–82 ms). Chromium and WebKit: 0 errors, 0 GL errors, 0 draws at rest.
