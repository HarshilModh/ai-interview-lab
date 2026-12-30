from pathlib import Path

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand

from loans.seed import seed_users


class Command(BaseCommand):
    help = "Start the service on port 8080 with a new database holding the seeded users."

    def handle(self, *args, **options) -> None:
        Path(settings.DATABASES["default"]["NAME"]).unlink(missing_ok=True)
        call_command("migrate", verbosity=0)
        seed_users()
        call_command("runserver", "8080", use_reloader=False)
