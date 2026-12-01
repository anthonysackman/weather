# Build the station page (React + TypeScript + Vite) into static files
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# vite.config.ts writes to ../app/static/station
RUN mkdir -p /app/static && npm run build

# Use Python 3.10 slim image
FROM python:3.10-slim

# Set working directory
WORKDIR /app

# Copy requirements first for better caching
COPY requirements.txt .

# Install dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .
COPY --from=web /app/static/station /app/app/static/station

# Add the app directory to Python path
ENV PYTHONPATH=/app

# Create data directory for SQLite database
RUN mkdir -p /app/data

# Set default database path
ENV DB_PATH=/app/data/weather_display.db

# Expose port
EXPOSE 8000

# Run the application
CMD ["python", "app/main.py"]
