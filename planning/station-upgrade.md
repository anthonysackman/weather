# Station upgrade: handoff

Last updated 2026-12-23. Visual version: [station-upgrade-plan.html](station-upgrade-plan.html) (open in a browser).

This repo is public. Keep keys, Wi-Fi details, addresses and location out of it.

## State

- Rain gauge, radio link and uploads work.
- Temperature, humidity and pressure stopped 2026-12-20 20:05 PST. The board log shows `Sensor not found, sending rain only` with I2C timeouts (Error 263) on the BME280 (SDA 19, SCL 18). Suspected: damp air condensing on the sensor board, or the 6 ft cable. Not confirmed.
- The station page now shows station and sensor status separately, and counts rain-only uploads as reports.
- Battery level is unknown (nothing measures it).

## Hardware now

- ESP32 dev board, 3.7 V 3000 mAh LiPo, DFRobot DFR0559 charger, 10 W panel with 5 V output into USB IN.
- Weatherproof plastic box under a covered shelter, desiccant inside, parts raised on wood blocks, drip loops on the cables.
- About 6 ft of hand-run ~20 AWG wire to a post: BME280 in a 3D printed shield (white PLA), tipping bucket rain gauge on GPIO 27.

## Decided plan

| Part | Where | SDA / SCL | Address |
|---|---|---|---|
| SHT-30 weatherproof probe (Adafruit 4099, 1 m cable, extend it) | Post | 19 / 18, its own line | 0x44 |
| BME280, moved into the box, pressure only | Box | 21 / 22 | 0x76 |
| MAX17048 battery gauge (Adafruit 5580) | Box | 21 / 22 | 0x36 |
| VEML7700 light sensor, optional | Post, small clear box | 21 / 22 | 0x10 |

- Extension: twist SDA with a ground and SCL with a ground, solder, glue-lined heat shrink. 4.7k pull-ups on the probe line if the probe has none.
- Check battery connector polarity before plugging in the MAX17048.
- UV and wind sensors: skipped for now.
- Parts are not bought yet. The user plans to buy the SHT-30.

## To do

1. User: check the battery for swelling; dry and bench test the BME280.
2. Firmware: read the SHT-30, run its heater when humidity stays saturated, slow the long I2C line, read pressure from the BME280, send battery level.
3. A new packet field means flashing the receiver as well as the outdoor unit, then updating the server and station page.
4. Bench test with the full cable length before mounting.

## Open: cold charging

A LiPo must not be charged below 32 F, and the DFR0559 lists no cold cutoff. For now the panel should be unplugged during freezes. Candidate fix: BQ24074 charger with a 10k thermistor on the battery. Its output is at most 4.4 V, so the ESP32 would also need a 3.3 V regulator. Confirm the cold cutoff in the TI datasheet before buying (not yet verified).

## Working on it

- **Server and page:** this repo. Pushing to `main` does not deploy. In the server console: `cd /srv/weather && sudo bash scripts/deploy.sh`. The script clears old Docker files first, because the disk filled up once.
- **Firmware:** private repo `anthonysackman/weather-firmware`: `Weather Sensor` (outdoor, ESP-NOW with Wi-Fi fallback), `Weather Receiver` (indoor), `Weather ESP` (old Wi-Fi only version, kept as a way back). Copy `include/secrets.example.h` to `secrets.h` to build. On the user's PC it is in the PlatformIO `Projects` folder. Ask before uploading to a board.
- **Board log:** plug the outdoor unit into the PC and open serial at 115200. It resets and prints the log. After a reset it takes about 5 reports to find the receiver's channel again.
- **No Node.js on the user's PC**, so the page only builds during deploy.

## How the user likes it

- Simplest version first, and as low power and self-sufficient as possible.
- Page text: data and status, no explanations or advice. Red when data isn't arriving.
- Check current parts and stock before recommending hardware.
