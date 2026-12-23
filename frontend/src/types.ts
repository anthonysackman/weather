export type Kind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';
export type Metric = 'temperature' | 'humidity' | 'pressure' | 'rain';

export interface Current {
  success: boolean;
  configured: boolean;
  gauge_online: boolean;
  history_available: boolean;
  current: { temperature: number | null; humidity: number | null; pressure: number | null; at: string | null; online?: boolean };
  estimate: { temperature: number | null; humidity: number | null; pressure: number | null };
  today: { high: number | null; low: number | null; rain: number | null };
  insights: {
    pressure_change_3h: number | null;
    pressure_trend: string | null;
    temperature_rate?: number | null;               // °F per hour, from recent readings
    model_bias?: { degrees: number; hours: number } | null; // model minus station
    dew_point: number | null;
    rain_last_hour: number | null;
    rain_year: number | null;
    rain_year_gauge_days?: number;
    rain_year_days?: number;
    rain_year_difference: number | null;
  };
}

export interface Conditions {
  kind: Kind; is_day: boolean; description: string;
  temperature: number | null; feels_like: number | null; low: number | null; high: number | null;
  sunrise: string; sunset: string;
  wind_speed: number | null; wind_gusts: number | null; wind_degrees: number | null; wind_from: string | null;
  uv_max: number | null; uv_now?: number | null; uv_peak_time?: string | null;
  uv_hours?: { time: string; uv: number }[];
}
export interface Hour { time: string; kind: Kind; is_day: boolean; temperature: number; chance: number | null }
export interface Day { date: string; kind: Kind; description: string; low: number; high: number; precipitation: number | null }
export interface Alert {
  event: string; severity: string; headline?: string; starts?: string; ends?: string;
  description: string; instruction?: string;
}
export interface River {
  name?: string; stage: number; trend: string; level: string; stages: { minor?: number | null };
  observed: [string, number][]; forecast: [string, number][]; forecast_peak?: { stage: number; time: string } | null;
}
export interface TideEvent { time: string; type: 'high' | 'low'; height: number }
export interface Outlook {
  success: boolean; configured: boolean;
  forecast?: { conditions: Conditions; callouts: { icon: string; text: string }[]; hourly: Hour[]; daily: Day[] };
  alerts?: Alert[] | null;
  river?: River | null;
  air?: { aqi: number; category: string; pm2_5: number } | null;
  tides?: { name: string; events: TideEvent[] } | null;
  moon?: { phase: string; illumination: number; angle: number; rise?: string; set?: string; next_full?: string; next_new?: string } | null;
  sun?: {
    sunrise?: string; sunset?: string; dawn?: string; dusk?: string; noon?: string; day_length?: number;
    change?: number; tomorrow_sunrise?: string; golden_evening_start?: string; noon_altitude?: number;
  } | null;
  radar?: string | null;
  ground?: Ground | null;
  aurora?: Aurora | null;
}

export interface Aurora {
  now: number | null; max_24h: number | null; max_at: string | null;
  chance?: number | null; chance_north?: number | null;
  nights?: { date: string; max_kp: number; cloud_cover: number | null }[];
}

export interface Ground {
  freezing_level?: number | null; freezing_low?: number | null; freezing_high?: number | null;
  snowfall_24h?: number | null; snow_depth?: number | null;
  soil_temperature?: number | null; soil_moisture?: number | null;
}

export interface Point {
  time: string;
  temperature: Series; humidity: Series; pressure: Series; rain: Series;
}
export interface Series { station: number | null; estimate: number | null; last_year: number | null }
export interface History {
  success: boolean; configured: boolean; range: string;
  resolution: 'minutes' | 'hour' | 'day'; step_minutes?: number; points: Point[];
}

export const RANGES = ['1h', '3h', '6h', '12h', '24h', '7d', '30d', '1y'] as const;
export type Range = (typeof RANGES)[number];

export interface DeviceHealth {
  success: boolean; configured: boolean;
  state: 'on_time' | 'late' | 'offline' | 'sensor_fault' | 'never';
  heard_at?: string | null; // last upload of any kind, rain included
  expected_seconds: number; late_after_seconds?: number; offline_after_seconds?: number;
  last_at?: string; age_seconds?: number; next_expected_at?: string; overdue_seconds?: number; first_at?: string;
  day?: { received: number; expected: number; percent: number };
  week?: { received: number; expected: number; percent: number };
  tips_24h?: number | null; average_seconds?: number | null; longest_gap_seconds?: number | null;
  outages?: { start: string; end: string | null; seconds: number; ongoing: boolean }[];
  hourly?: { hour: string; count: number }[];
  recent?: { at: string; tips: number | null; counter: number | null; gap_seconds: number | null; temperature: number | null; humidity: number | null; pressure: number | null }[];
}
