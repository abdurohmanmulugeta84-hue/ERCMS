"""
Management command: ensure_admin

Creates or updates the System Administrator account using environment variables.
Safe to run multiple times — updates the password if the user already exists.

Usage (Render one-off job or build command):
    python manage.py ensure_admin --settings=config.settings.production

Environment variables read:
    ADMIN_USERNAME   (default: admin)
    ADMIN_EMAIL      (default: admin@ercms.local)
    ADMIN_PASSWORD   (required — no default in production)
"""
import os
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

User = get_user_model()


class Command(BaseCommand):
    help = "Create or update the initial System Administrator account."

    def handle(self, *args, **options):
        username = os.environ.get("ADMIN_USERNAME", "admin")
        email    = os.environ.get("ADMIN_EMAIL",    "admin@ercms.local")
        password = os.environ.get("ADMIN_PASSWORD", "")

        if not password:
            self.stderr.write(
                self.style.ERROR(
                    "ADMIN_PASSWORD environment variable is not set. Skipping."
                )
            )
            return

        user, created = User.objects.get_or_create(
            username=username,
            defaults={
                "email":        email,
                "first_name":   "System",
                "last_name":    "Administrator",
                "role":         "admin",
                "is_active":    True,
                "is_staff":     True,
                "is_superuser": True,
            },
        )

        # Always update the password and ensure correct flags
        user.set_password(password)
        user.email        = email
        user.role         = "admin"
        user.is_active    = True
        user.is_staff     = True
        user.is_superuser = True
        user.save()

        if created:
            self.stdout.write(
                self.style.SUCCESS(f"Admin user '{username}' created successfully.")
            )
        else:
            self.stdout.write(
                self.style.SUCCESS(f"Admin user '{username}' updated successfully.")
            )
