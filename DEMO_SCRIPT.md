# Davy — Master Demo & Video Script (Under 3 Minutes)

> **Planning script.** The final video ([YouTube](https://youtu.be/mRgL3kqheIE)) runs **2:57** and opens with the tampering precedents, then Chinakuri No. 3, then Davy.
> Its narration differs in wording from the lines below; the video's captions are the final text. Live 3D/2D scenes use the
> browser copy of Davy's logic; the QNX scenes are recorded from QNX 8.0 in QEMU ([evidence/2026-12-15-a199c19-security](evidence/2026-12-15-a199c19-security/SECURITY_SCORECARD.md)).

**Target runtime:** **2:50** (10 s safety margin under the 3:00 hackathon limit; ~385 spoken words at ~140 wpm).  
**Format:** 1920×1080, 30 fps · Calm, factual narration (synthetic voice, ElevenLabs) · Unified offline 3D demo (`davy/web/index.html`) + real QNX 8.0 terminal session (`evidence/` or live QEMU).  
**Ground rules (say explicitly):**
- The 3D browser UI runs Davy's own logic (`davy.js`, verified to 140,000 steps against `core/davy.c`) in a simulated mine — **never imply the browser is running QNX**.
- The QNX part is real: QNX 8.0 in QEMU with a custom security policy, shown live in terminal or via the recorded session (`terminal.html` / `evidence/qnx-session-84fe755.txt`).
- Keep *"methane explosion"* and *"proven tampering"* strictly separate: Chinakuri No. 3 (Dec 2026) is an ongoing rescue with a **suspected methane buildup under investigation**; Pike River (2010), Upper Big Branch (2010), and Listvyazhnaya (2021) have **established inquiry/court findings of tampering**.

---

## Pre-Flight Checklist (2 Minutes Before Recording or Live Demo)

1. **Start the unified 3D demo** (100% offline, no CDN dependencies):
   ```sh
   python3 -m http.server 8078 -d /Users/sahvendraz/Desktop/QNX/davy/web
   ```
   Open `localhost:8078` in the browser at 1920×1080. Verify `Labels: On`, `Sound: On` (or off if recording clean voiceover separately), and `Speed: 1×`.
2. **Optional live QNX terminal** (or use the built-in **Evidence → QNX Terminal** replay tab if presenting offline without QEMU):
   ```sh
   qnx/boot.sh && qnx/ssh.sh 'echo up'
   POLICY=1 qnx/run.sh
   ```
   Complete the official reference-gas check (`davy-ctl test`, `gas 220`, `gas 40`) before starting.
3. **Key demo hotkeys (`davy/web`):** `1`–`6` camera presets (`1` Overview, `2` Coal face, `3` Machine, `4` Sensors, `5` Safety cabinet, `6` Haulage) · `W`/`S` drive along entry · `Space` pause/resume mid-fault · `L` toggle 3D labels · `R` reset scenario · `T` 5-chapter Auto-Tour.

---

## Opening Variants (0:00–0:25)

### Variant A — Real-Life Cases (Recommended)
> "On December 13, 2026, an underground explosion ripped through Chinakuri No. 3 Colliery near Asansol in West Bengal — killing two miners and trapping over forty more in hazardous gas, with preliminary reports pointing to a suspected methane buildup. Underground methane still kills when protection fails. And in past disasters, protection didn't just fail by accident. At Pike River in 2010, twenty-nine men died; the inquiry found a plastic bag over a sensor, compressed air blown onto heads, and metal clips across machine trips. At Upper Big Branch, a superintendent pleaded guilty to ordering a monitor rewired. At Listvyazhnaya in 2021, fifty-one died after gas-control software settings were altered.
>
> Davy is a methane safety interlock on QNX 8.0 that doesn't just trust the sensor — it expects someone to try to cheat it."

### Variant B — Unnamed Fallback (If Team Prefers Not to Name Specific Tragedies)
> "Underground methane still kills when mine protection fails — and inquiries keep finding the same shortcuts. A plastic bag over a gas sensor. A blast of compressed air. A jumper across the shutoff switch. Software thresholds quietly changed to keep coal moving.
>
> Davy is a methane safety interlock on QNX 8.0 that doesn't just trust the sensor — it expects someone to try to cheat it."

---

## Scene-by-Scene Script (2:50 Total)

| Time | Camera / Action (`davy/web` or QNX) | On-Screen Visual & Caption | Narration (Voiceover) |
|---|---|---|---|
| **0:00–0:25** | Title / real-world context cards (Chinakuri No. 3 Dec 2026 → Pike River 2010 / UBB 2010 / Listvyazhnaya 2021 → Davy) | *"Chinakuri No. 3 Colliery, ECL · 13 Dec 2026 · Suspected CH₄ buildup (under investigation)"* → *"Pike River · Upper Big Branch · Listvyazhnaya: proven sensor & software tampering"* → *"Davy — Anti-Tamper Methane Interlock on QNX 8.0"* | Read **Variant A** (or B). |
| **0:25–0:45** | Live 3D demo on **Normal shift**; press `2` (**Coal face**), then `1` (**Overview**) and tap `S`/`W` briefly to show the mine entry & haulage. | Sculpted coal face, spinning cutter drum, articulated bridge conveyor, dual shuttle cars, live SCADA CH₄ strip chart, Davy flame lamp, and **Davy vs. Normal 1-Sensor** strip both green (`CUTTING`). Yellow badge: *Simulation · browser · davy.js*. | "This is Davy's own logic running in a simulated coal section — continuous miner at the face, bridge conveyor, shuttle cars, and two systems watching the same methane: a normal one-sensor monitor, and Davy." |
| **0:45–1:12** | Click **Card 1: Bag sensor 1** (auto-switches to `4` **Sensors**). Press `Space` briefly right as Davy trips to let judges read the comparison strip, then press `Space` to resume. | Translucent bag wraps Sensor 1 on the boom; SCADA chart shows S1 sagging while S2 tracks the seam leak past 2.0%. **Normal 1-Sensor** card flashes red (`STILL CUTTING! Fooled in explosive gas`); **Davy** card locks green (`POWER OFF · Stopped before ignition`), 3D cabinet HMI shows `CH4 >= 2.0%` / `FAULT: DIFFER`. | "Now let's cheat it, just like Pike River. Pull a plastic bag over Sensor 1. A normal single-sensor monitor stays fooled and keeps cutting in explosive gas. Davy carries two sensors, believes the worse one, opens both breakers at two percent, and locks until an official clears and re-tests it." |
| **1:12–1:38** | Set speed `2×`. Click **Card 2: Blow clean air**, then **Card 4: Wedge Start button** (auto-switches to `5` **Safety**). | Compressed-air jet blasts Sensor 1 below the mine-air floor → instant `TRIP_FAULT` before any leak arrives. Next, jammed Start button is rejected; only a fresh press restarts the miner. | "Blast Sensor 1 with compressed air? No working mine has air that clean — Davy trips before any gas even arrives. Wedge the Start button? A held switch is not a fresh press; the cutter stays off." |
| **1:38–2:05** | Click **Card 6: Bridge both breakers** (speed `2×`), then **Card 5: Bag both sensors** (toggle *Coal rule* off to show honest defeat). | Orange-red spark flare erupts at the coal face in >2.0% methane; 3D cabinet HMI flashes `BRIDGED BREAKER` / `IGNITION HAZARD`. Verdict card opens with **KNOWN DEFEAT** and exact C source lines. | "We also show where software loses. Wire around both breakers and Davy sees the illegal current, raises a tamper lock, and logs it — but cannot physically open a bridged wire. Bag both sensors together with our experimental coal rule off, and two identical lies agree. Honesty about limits is part of safety." |
| **2:05–2:36** | Switch to **QNX 8.0 terminal** (live QEMU or **Evidence → QNX Terminal** tab, `2×` rate) + flash **Evidence → Root table**. | Real QNX 8.0 session (`judge.sh security` & `judge.sh qnx`): per-process security types (`panel_t`, `official_t`, `visitor_t`), `root` refused on wrong type, known no-type gap, 203 ms trip to both breakers open, `SIGKILL` mid-cut → permits expire and power stays off even after restart. | "Now the real system: QNX 8.0 in QEMU, with our security policy loaded. Even root is refused if it runs under the wrong security type — while root with no type remains a documented gap. When methane crosses two percent, both breakers open in about two hundred milliseconds. Kill Davy mid-cut and its permits expire: power drops on its own and stays locked until an official resets and passes a reference-gas test." |
| **2:36–2:50** | Show **Proof / Scorecard** (or `build/robot` summary + **Davy** end card). | *576,000 adversarial robot attempts (`core/robot.c`) · 140,000-step C↔JS parity · 133/133 QNX policy checks & 26/26 root confinement checks · 3 documented defeats, 0 undocumented*. End tagline on screen. | "We threw an adversarial robot miner at Davy's real C logic — five hundred seventy-six thousand attempts. It found the three defeats we just showed you, and no others. Davy: don't just trust the sensor — verify the system protecting the miners." |

---

## Live QNX Command Reference (If Running Live Instead of Terminal Replay)

```sh
# 1. Root with no/wrong type cannot start the cutter
/data/davy/build/qnx/davy-ctl start && /data/davy/build/qnx/davy-ctl status
# Expected: state=LOCKED motor=0 guarded=1

# 2. Authorized panel type starts the cutter
on -T panel_t -u 803:803 /data/davy/build/qnx/davy-ctl start && /data/davy/build/qnx/davy-ctl status
# Expected: state=RUN motor=1

# 3. Rogue process trying to forge a permit is refused by QNX kernel policy
on -T visitor_t /data/davy/build/qnx/davy-cheat permit
# Expected: refused by QNX security policy
```

**Fallback if live QEMU stalls:** Open the **Evidence** modal directly inside `davy/web/index.html` (tabs: *Root table*, *Kill & freeze*, *Timing*, *QNX terminal*) and state that it is the recorded QNX 8.0 session from `evidence/qnx-session-84fe755.txt`.

---

## Claims & Source Verification

| Claim in Script | Source & Verification Status |
|---|---|
| **Chinakuri No. 3 Colliery (ECL, Sodepur Area, Kulti/Asansol, West Bengal), 13 Dec 2026:** explosion during second shift, at least 2 confirmed dead, 40–53+ workers feared trapped, main ventilation fan knocked out, suspected methane buildup under investigation | Press Information Bureau (PIB Delhi, Release ID 2349197, 14 Dec 2026); *The Hindu*, *The Indian Express*, *Hindustan Times* (14 Dec 2026). **Important:** exact cause is under official investigation — do not claim tampering at Chinakuri. |
| **Pike River, NZ (19 Nov 2010, 29 killed):** plastic bag over sensor, compressed air blown onto sensors, metal clips overriding machine trips, ≥14 bypass reports | Royal Commission on the Pike River Coal Mine Tragedy (2012), Vol. 2, Ch. 10, paras 51–56 (**Established**). |
| **Upper Big Branch, WV (5 Apr 2010, 29 killed):** superintendent pleaded guilty to conspiracy including ordering a monitor rewired; MSHA warned of covered heads & bridged shutoffs | MSHA Program Information Bulletin P10-12 (2010); Gary May guilty plea (2012) (**Established**). |
| **Listvyazhnaya, Siberia (25 Nov 2021, 51 killed):** gas-control software settings altered; chief engineer sentenced (May 2024) | Court conviction reported May 2024; documented in `Davy-Research/06_REAL_WORLD_MONITORING_FAILURES.md` (**Established**). |
| **QNX timing (~203 ms), security policy table, 576,000 robot attempts, 140,000-step C↔JS parity** | Repo evidence files: `web/evidence/security-1d90cf6.md`, `web/evidence/qnx-scorecard-1d90cf6.md`, `web/evidence/qnx-checks-policy-1d90cf6.txt`, `web/parity.mjs`. Labels *"Simulated mine"*, *"not certified"*, and *"QEMU, not hardware"* remain visible on screen. |

---

## Audio Mastering Command (Optional Post-Production)
To mix a clean recorded voiceover (`voice.wav`) over the captured silent/ambient video:
```sh
ffmpeg -i video/davy-try-to-cheat-it.mp4 -i voice.wav \
  -filter_complex "[0:a]volume=0.4[b];[b][1:a]amix=inputs=2:normalize=0[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac video/davy-final-voiced.mp4
```
