"""
Data migration: creates the initial System Administrator account if it does
not already exist.

Credentials are read from environment variables so they are never hardcoded:
  ADMIN_USERNAME   (default: admin)
  ADMIN_EMAIL      (default: admin@ercms.local)
  ADMIN_PASSWORD   (default: Admin@12345  — change immediately after first login)

Set these in the Render environment variables dashboard before deploying.
"""
from django.db import migrations


def create_initial_admin(apps, schema_editor):
    import os
    from django.contrib.auth.hashers import make_password

    User = apps.get_model("accounts", "CustomUser")

    username = os.environ.get("ADMIN_USERNAME", "admin")
    email    = os.environ.get("ADMIN_EMAIL",    "admin@ercms.local")
    password = os.environ.get("ADMIN_PASSWORD", "Admin@12345")

    # Only create if no admin exists yet — safe to re-run
    if User.objects.filter(role="admin").exists():
        return

    User.objects.create(
        username=username,
        email=email,
        first_name="System",
        last_name="Administrator",
        role="admin",
        is_active=True,
        is_staff=True,
        is_superuser=True,
        password=make_password(password),
    )


def reverse_initial_admin(apps, schema_editor):
    # Do nothing on reverse — never auto-delete an admin account
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0002_passwordresettoken"),
    ]

    operations = [
        migrations.RunPython(create_initial_admin, reverse_initial_admin),
    ]
