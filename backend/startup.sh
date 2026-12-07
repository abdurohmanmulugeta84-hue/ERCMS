#!/bin/bash
# startup.sh — runs before Gunicorn starts on Cloud Run
# Handles migrations, static files, and admin account creation.

set -e

echo "=== ERCMS Startup ==="
echo "Settings: $DJANGO_SETTINGS_MODULE"

# Collect static files (needs SECRET_KEY to be set in env)
echo "--- Collecting static files ---"
python manage.py collectstatic --noinput --settings=$DJANGO_SETTINGS_MODULE

# Run database migrations
echo "--- Running migrations ---"
python manage.py migrate --noinput --settings=$DJANGO_SETTINGS_MODULE

# Create or update the admin account
echo "--- Ensuring admin account ---"
python manage.py ensure_admin --settings=$DJANGO_SETTINGS_MODULE

echo "=== Startup complete — starting Gunicorn ==="

# Start Gunicorn
exec gunicorn config.wsgi:application \
    --bind 0.0.0.0:$PORT \
    --workers 2 \
    --threads 2 \
    --timeout 120 \
    --log-file - \
    --access-logfile -
