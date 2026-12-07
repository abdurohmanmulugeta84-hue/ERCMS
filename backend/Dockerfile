# ── ERCMS Backend — Google Cloud Run ─────────────────────────────────────────
FROM python:3.11-slim

# Prevent .pyc files and buffer stdout/stderr
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

# System dependencies for psycopg2
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy source
COPY . .

# Make startup script executable
RUN chmod +x startup.sh

# Cloud Run injects PORT at runtime (default 8080)
ENV PORT=8080
ENV DJANGO_SETTINGS_MODULE=config.settings.production

# Run as non-root for security
RUN adduser --disabled-password --gecos "" appuser && chown -R appuser /app
USER appuser

EXPOSE 8080

# startup.sh runs migrations, collectstatic, ensure_admin, then starts Gunicorn
CMD ["./startup.sh"]
