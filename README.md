# Weather Display API

A comprehensive weather API designed for ESP32 weather displays with device management, authentication, and address-based configuration.

<!-- Workflow test: will trigger GitHub Actions deploy when pushed -->

## Features

- 🌤️ **Comprehensive Weather Data** - Current conditions, hourly/daily forecasts, moon phase
- 🌫️ **Air Quality Monitoring** - Real-time AQI and pollutant data (PM2.5, PM10, O3, NO2, CO, SO2)
- 📍 **Address Geocoding** - Convert street addresses to coordinates automatically
- 🔐 **Secure Admin Interface** - Basic auth protected device management
- 🎯 **Device Management** - Register and configure multiple ESP32 devices
- 🌍 **Multiple Data Sources**
  - Open-Meteo API (weather, air quality & geocoding)
  - AstronomyAPI (moon phase)
  - OpenStreetMap Nominatim (address geocoding)
  - CAMS ENSEMBLE (air quality data via Open-Meteo)

## Quick Start

### 1. Install Dependencies

```bash
pip install -r requirements.txt
```

### 2. Configure Environment Variables

Create a `.env` file:

```env
# Optional: Astronomy API credentials (for moon phase data)
ASTRONOMY_API_ID=your_app_id
ASTRONOMY_API_SECRET=your_app_secret

# Optional: Custom database path
DB_PATH=./weather_display.db

# Optional: Custom port
PORT=8000
```

### 3. Create Admin User

```bash
python create_admin.py admin yourpassword123
```

### 4. Run the Server

```bash
python app/main.py
```

The server will start on `http://localhost:8000`

## API Endpoints

### Public Endpoints (No Auth Required)

#### Get Device Weather
```
GET /api/device/{device_id}/weather
```

Returns comprehensive weather data for a registered device.

**Response:**
```json
{
  "success": true,
  "device": {
    "device_id": "abc123...",
    "name": "Living Room Display",
    "address": "123 Main St, Miami, FL"
  },
  "weather": {
    "temperature": 75.2,
    "feels_like": 73.8,
    "humidity": 65,
    "weather_description": "Partly cloudy",
    "windspeed": 8.5,
    "sunrise": "2024-01-15T06:45:00",
    "sunset": "2024-01-15T18:30:00",
    "hourly_forecast": [...],
    "daily_forecast": [...],
    "moon_phase": {
      "phase": "Waxing Crescent",
      "illumination": 23.5
    }
  },
  "air_quality": {
    "aqi": 42,
    "category": "Good",
    "dominant_pollutant": "PM2.5",
    "pm2_5": 10.2,
    "pm10": 18.5
  }
}
```

#### Get Flexible Device Data
```
GET /api/device/{device_id}/data?include=weather,air_quality&hourly_limit=24
```

Returns filtered data for web applications. Supports query parameters:
- `include` - Comma-separated categories: `weather`, `hourly`, `daily`, `lunar`, `astronomy`, `air_quality`
- `exclude` - Comma-separated categories to exclude
- `hourly_limit` - Number of hourly forecast hours (default: 168)
- `daily_limit` - Number of daily forecast days (default: 7)

If no `include` is specified, all categories are returned by default.

### Admin Endpoints (Basic Auth Required)

#### List All Devices
```
GET /api/devices
Authorization: Basic base64(username:password)
```

#### Create Device
```
POST /api/devices
Authorization: Basic base64(username:password)
Content-Type: application/json

{
  "name": "Living Room Display",
  "address": "123 Main St, Miami, FL 33101"
}
```

The API will automatically geocode the address to coordinates.

#### Get Device Details
```
GET /api/devices/{device_id}
Authorization: Basic base64(username:password)
```

#### Update Device
```
PUT /api/devices/{device_id}
Authorization: Basic base64(username:password)
Content-Type: application/json

{
  "name": "Updated Name",
  "address": "New Address"
}
```

#### Delete Device
```
DELETE /api/devices/{device_id}
Authorization: Basic base64(username:password)
```

### Legacy Test Endpoints

These endpoints are available for testing:

- `GET /` - Test interface
- `GET /geo?city=Miami&state=FL` - Geocoding test
- `GET /weather?lat=25.7617&lon=-80.1918&timezone=America/New_York` - Weather test
- `GET /airquality?lat=25.7617&lon=-80.1918&timezone=America/New_York` - Air quality test
- `GET /moon?lat=25.7617&lon=-80.1918` - Moon phase test
- `GET /combined?city=Miami&state=FL` - Combined test

## Rain Gauge

A public page at `/rain` shows gauge rainfall against the same dates last year.
Days the gauge did not fully cover are filled with modelled rain from Open-Meteo.

### Upload (ESP32)

```
POST /api/device/{device_id}/rain
Authorization: Bearer key_id:key_secret
Content-Type: application/json

{"total_tips": 42, "mm_per_tip": 0.169}
```

`total_tips` is the gauge's running counter. The server stores the increase since
the previous upload, so repeated or missed uploads do not double or lose tips.
The first upload only sets the starting point. Upload every 5 minutes, even when
it is dry, so dry days can be told apart from outages. The key must belong to the
device owner or an admin.

### Public data (No Auth Required)

- `GET /api/rain` - totals for displays (inches)
- `GET /api/rain/history` - daily, monthly and running totals

Both show the gauge that uploaded most recently, at the address of its device.

### Weather dashboard

`/station` is a public dashboard for temperature, humidity, pressure and rain
over 24 hours, 7 days, 30 days or a year, beside the same dates last year.
Open-Meteo estimates are drawn next to the station's own readings.

The upload above also accepts optional `temperature_c`, `humidity` and
`pressure_hpa`. Public data: `GET /api/station` (current conditions) and
`GET /api/station/history?range=24h|7d|30d|1y`.

The dashboard updates live over Server-Sent Events (`GET /api/station/stream`).
The solar powered station sleeps between reports and uploads every 5 minutes, so
rain shows up with its next report. History keeps at most one row per four
minutes, plus every change in the rain count. A station silent for 15 minutes is
shown as offline.

`GET /api/station/outlook` adds the 7 day forecast (Open-Meteo), official alerts
and radar (US National Weather Service), air quality, tides, the sun and moon and a river
level from NOAA. The river gauge defaults to `MVEW1` (Skagit River near Mount
Vernon, WA); set the `RIVER_GAUGE` environment variable to change it, or set it
empty to hide the river. Tides come from the closest NOAA tide station within
60 km; set `TIDE_STATION` to a station ID to choose another, or set it empty to
hide tides. The station name is shown publicly and hints at where you are. The
sun times, moon phase, rise and set are calculated on the server. Alerts, radar and tides only
cover the United States.

Public account registration is disabled. Create users with `create_admin.py`.

## Admin Web Interface

Access the admin interface at `http://localhost:8000/admin`

Features:
- 🔐 Secure login with Basic Auth
- ➕ Add new devices with address autocomplete
- 📝 View all registered devices
- 🗑️ Delete devices
- 🧪 Test weather data for each device
- 📊 View device last-seen timestamps

## ESP32 Integration

### Example ESP32 Code

```cpp
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

const char* DEVICE_ID = "your_device_id_here";
const char* API_URL = "http://your-server:8000/api/device/";

void getWeather() {
  HTTPClient http;
  String url = String(API_URL) + DEVICE_ID + "/weather";
  
  http.begin(url);
  int httpCode = http.GET();
  
  if (httpCode == 200) {
    String payload = http.getString();
    
    // Parse JSON
    DynamicJsonDocument doc(8192);
    deserializeJson(doc, payload);
    
    float temp = doc["weather"]["temperature"];
    int humidity = doc["weather"]["humidity"];
    String description = doc["weather"]["weather_description"];
    
    // Update your display here
    Serial.printf("Temp: %.1f°F, Humidity: %d%%, %s\n", 
                  temp, humidity, description.c_str());
  }
  
  http.end();
}
```

### Device ID

When you create a device in the admin interface, a unique device ID is generated. Use this ID in your ESP32 code to fetch weather data.

The device ID serves as authentication - only devices with valid IDs can access weather data.

## Database Schema

### Devices Table
- `device_id` - Unique identifier (auto-generated)
- `name` - Display name
- `address` - Street address
- `lat`, `lon` - Geocoded coordinates
- `timezone` - IANA timezone
- `display_settings` - JSON settings (future use)
- `last_seen` - Last API call timestamp
- `created_at`, `updated_at` - Timestamps

### Users Table
- `username` - Admin username
- `password_hash` - Bcrypt hashed password
- `created_at` - Creation timestamp

## Development

### Project Structure

```
weather/
├── app/
│   ├── api/
│   │   ├── admin.py          # Admin web interface
│   │   ├── datatest.py       # Legacy test endpoints
│   │   ├── devices.py        # Device management API
│   │   └── health.py         # Health check endpoints
│   ├── auth/
│   │   ├── middleware.py     # Auth decorator
│   │   └── utils.py          # Password hashing
│   ├── database/
│   │   ├── db.py            # Database operations
│   │   └── models.py        # Data models
│   ├── services/
│   │   ├── address_client.py    # Address geocoding
│   │   ├── air_quality_client.py # Air quality & AQI
│   │   ├── astronomy_client.py  # Moon phase
│   │   ├── geo_client.py        # City/state geocoding
│   │   └── weather_client.py    # Weather data
│   ├── templates/
│   │   ├── admin.html       # Admin interface
│   │   └── index.html       # Test interface
│   └── main.py              # Application entry point
├── create_admin.py          # CLI tool to create admin users
├── requirements.txt
└── README.md
```

### Adding New Admin Users

```bash
python create_admin.py <username> <password>
```

### Database Location

By default, the SQLite database is created at `./weather_display.db`

You can customize this with the `DB_PATH` environment variable.

## Docker Deployment

Build and run with Docker Compose (the stack is defined in `compose.yaml`):

```bash
docker compose -f compose.yaml build
docker compose -f compose.yaml up -d --force-recreate --remove-orphans
```

For local development you can override the production paths by setting `ENV_FILE`/`DB_FILE` before running Compose so it uses repo-local secrets:

```bash
mkdir -p etc/weather
cat <<'EOF' > etc/weather/.env
DB_PATH=./weather_display.db
PORT=8000
ASTRONOMY_API_ID=...
ASTRONOMY_API_SECRET=...
EOF

ENV_FILE=./etc/weather/.env DB_FILE=./weather_display.db docker compose -f compose.yaml up -d --force-recreate --remove-orphans
```

## Security Notes

- **Device IDs** serve as authentication for ESP32 devices
- **Basic Auth** protects admin endpoints
- Store your `.env` file securely and don't commit it to version control
- Use HTTPS in production
- Consider adding rate limiting for production use

## Gift-Ready Setup

This API is designed to be easily gifted:

1. Deploy the API to a server (Heroku, DigitalOcean, etc.)
2. Create a device in the admin interface with the recipient's address
3. Flash the ESP32 with the device ID
4. The recipient gets a working weather display with no configuration needed!

## Future Enhancements

- [ ] Weather alerts and notifications
- [ ] Custom display themes per device
- [ ] Historical weather data storage
- [ ] Multiple location support per device
- [ ] Email notifications for offline devices
- [ ] API rate limiting
- [ ] OAuth2 authentication option

## License

MIT License - Feel free to use this for personal or commercial projects!

## Credits & Attribution

- Weather data: [Open-Meteo](https://open-meteo.com/)
- Air quality data: [CAMS ENSEMBLE](https://ads.atmosphere.copernicus.eu/cdsapp#!/dataset/cams-global-atmospheric-composition-forecasts) via [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api)
- Moon phase: [AstronomyAPI](https://astronomyapi.com/)
- Geocoding: [OpenStreetMap Nominatim](https://nominatim.openstreetmap.org/)

### Air Quality Data Attribution

Air quality data is provided by the Copernicus Atmosphere Monitoring Service (CAMS) ENSEMBLE model, accessed through the Open-Meteo Air Quality API. The data includes:
- PM2.5 and PM10 particulate matter
- Ozone (O₃)
- Nitrogen Dioxide (NO₂)
- Carbon Monoxide (CO)
- Sulfur Dioxide (SO₂)

The Air Quality Index (AQI) is calculated using the US EPA standard based on these pollutant concentrations.
